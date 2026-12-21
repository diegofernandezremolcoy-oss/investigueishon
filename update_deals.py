#!/usr/bin/env python3
"""
Actualizador diario de ofertas de Steam (Chile - CLP).
Consulta la tienda pública de Steam, extrae descuentos y reseñas,
calcula un puntaje de prioridad (descuento + reseñas positivas)
y guarda los datos para el panel web y el historial diario.
"""

from __future__ import annotations

import html
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DEALS_JSON = DATA_DIR / "deals.json"
DEALS_JS = DATA_DIR / "deals.js"
HISTORY_JSON = DATA_DIR / "history.json"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

# Fuentes a consultar en Steam Search (Chile, Español, solo juegos de pago en oferta)
# Ampliamos páginas y tamaño de lote para cubrir ~1.000+ juegos en oferta cada día
SEARCH_FEEDS = [
    {"label": "top_sellers", "params": {"filter": "topsellers", "specials": "1", "category1": "998", "hidef2p": "1"}, "pages": 5},
    {"label": "best_reviewed", "params": {"sort_by": "Reviews_DESC", "specials": "1", "category1": "998", "hidef2p": "1"}, "pages": 5},
    {"label": "featured", "params": {"specials": "1", "category1": "998", "hidef2p": "1"}, "pages": 3},
    {"label": "lowest_price", "params": {"sort_by": "Price_ASC", "specials": "1", "category1": "998", "hidef2p": "1"}, "pages": 2},
]

COUNTRY_CODE = "CL"
LANGUAGE = "spanish"
PAGE_SIZE = 100


def fetch_steam_search_page(extra_params: dict[str, str], start: int = 0, count: int = PAGE_SIZE) -> str:
    params = {
        "query": "",
        "start": str(start),
        "count": str(count),
        "dynamic_data": "",
        "cc": COUNTRY_CODE,
        "l": LANGUAGE,
        "infinite": "1",
        **extra_params,
    }
    url = "https://store.steampowered.com/search/results/?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json, text/javascript, */*; q=0.01",
            "Accept-Language": "es-CL,es-419;q=0.9,es;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8", errors="replace"))
    return payload.get("results_html", "")


def parse_clp_price(raw_text: str) -> int | None:
    if not raw_text:
        return None
    cleaned = html.unescape(raw_text).strip()
    digits = re.sub(r"[^\d]", "", cleaned)
    if not digits:
        return None
    return int(digits)


def parse_review_tooltip(tooltip_html: str) -> tuple[str, int | None, int | None]:
    if not tooltip_html:
        return ("Sin reseñas", None, None)
    text = html.unescape(tooltip_html)
    # Ejemplo ES: "Extremadamente positivas<br>El 98 % de las 650,234 reseñas de los usuarios para este juego son positivas."
    # Ejemplo EN: "Overwhelmingly Positive<br>98% of the 650,234 user reviews for this game are positive."
    parts = re.split(r"<br\s*/?>", text, flags=re.IGNORECASE)
    summary = re.sub(r"<[^>]+>", "", parts[0]).strip() if parts else "Sin reseñas"
    detail = re.sub(r"<[^>]+>", "", " ".join(parts[1:])).strip() if len(parts) > 1 else text

    pct_match = re.search(r"(\d{1,3})\s*%", detail)
    positive_pct = int(pct_match.group(1)) if pct_match else None

    # Extrae el conteo de reseñas (el número después del porcentaje)
    review_count = None
    after_pct = detail[pct_match.end():] if pct_match else detail
    count_match = re.search(r"(\d[\d.,\s]*\d|\d+)", after_pct)
    if count_match:
        count_digits = re.sub(r"[^\d]", "", count_match.group(1))
        if count_digits:
            review_count = int(count_digits)

    return (summary or "Sin reseñas", positive_pct, review_count)


def compute_priority_score(
    discount_pct: int,
    positive_pct: int | None,
    review_count: int | None,
) -> float:
    """
    Puntaje compuesto (0 a 100) que prioriza:
    - Mayor descuento (42% del peso, con curva suave para que descuentos de 30-50% en grandes juegos también destaquen)
    - Porcentaje de reseñas positivas (43% del peso)
    - Confianza por volumen de reseñas (15% del peso, escala logarítmica)
    Penaliza juegos sin reseñas o con reseñas mayormente negativas.
    """
    # Curva suave: 90% -> 95, 75% -> 87, 50% -> 71, 40% -> 63, 20% -> 45
    d_clamped = max(0.0, min(100.0, float(discount_pct)))
    discount_norm = (d_clamped / 100.0) ** 0.65 * 100.0
    discount_component = discount_norm * 0.42

    if positive_pct is None or review_count is None or review_count == 0:
        review_component = 15.0 * 0.43
        volume_component = 0.0
    else:
        review_component = max(0.0, min(100.0, float(positive_pct))) * 0.43
        # log10(50000) ~= 4.7 -> escala suave hasta 100
        volume_norm = min(100.0, (math.log10(max(1, review_count)) / 4.7) * 100.0)
        if positive_pct < 50:
            volume_norm *= 0.2
        elif positive_pct < 70:
            volume_norm *= 0.55
        volume_component = volume_norm * 0.15

    total = discount_component + review_component + volume_component

    # Bono adicional para joyas:
    # 1) Gran descuento (>=70%) + muy buenas reseñas (>=85%, >=200 reseñas)
    # 2) Clásicos aclamados (>=30% desc. + >=90% reseñas positivas, >=1.000 reseñas, ej. Stardew Valley)
    if positive_pct is not None and review_count is not None:
        if discount_pct >= 70 and positive_pct >= 85 and review_count >= 200:
            total = min(100.0, total + 4.5)
        elif discount_pct >= 30 and positive_pct >= 90 and review_count >= 1000:
            total = min(100.0, total + 3.5)

    return round(total, 1)


def parse_results_html(results_html: str) -> list[dict[str, Any]]:
    games: list[dict[str, Any]] = []
    # Cada resultado es un <a ... class="search_result_row ...">...</a>
    row_pattern = re.compile(
        r'(<a\s+[^>]*class="[^"]*search_result_row[^"]*"[^>]*>.*?</a>)',
        re.DOTALL | re.IGNORECASE,
    )

    for match in row_pattern.finditer(results_html):
        block = match.group(1)

        appid_match = re.search(r'data-ds-appid="(\d+)"', block)
        if not appid_match:
            continue  # Omitir paquetes/bundles sin app_id individual
        app_id = int(appid_match.group(1))

        href_match = re.search(r'href="([^"]+)"', block)
        url = html.unescape(href_match.group(1)).split("?")[0] if href_match else f"https://store.steampowered.com/app/{app_id}/"

        title_match = re.search(r'<span class="title">(.*?)</span>', block, re.DOTALL)
        if not title_match:
            continue
        title = html.unescape(re.sub(r"<[^>]+>", "", title_match.group(1))).strip()

        # Imagen
        img_match = re.search(r'<img[^>]+src="([^"]+)"', block)
        capsule_img = html.unescape(img_match.group(1)) if img_match else ""
        header_img = f"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/header.jpg"

        # Fecha de lanzamiento
        rel_match = re.search(r'<div class="[^"]*search_released[^"]*">(.*?)</div>', block, re.DOTALL)
        release_date = html.unescape(re.sub(r"<[^>]+>", "", rel_match.group(1))).strip() if rel_match else ""

        # Descuento y precios
        disc_match = re.search(r'data-discount="(\d+)"', block)
        if not disc_match:
            disc_match = re.search(r'<div class="discount_pct"[^>]*>\s*-?(\d+)\s*%\s*</div>', block)
        discount_pct = int(disc_match.group(1)) if disc_match else 0
        if discount_pct <= 0:
            continue

        orig_match = re.search(r'<div class="discount_original_price"[^>]*>(.*?)</div>', block, re.DOTALL)
        final_match = re.search(r'<div class="discount_final_price"[^>]*>(.*?)</div>', block, re.DOTALL)
        original_price = parse_clp_price(orig_match.group(1)) if orig_match else None
        final_price = parse_clp_price(final_match.group(1)) if final_match else None

        if final_price is None or final_price <= 0:
            continue

        # Reseñas
        rev_match = re.search(r'class="search_review_summary\s+([^"]*)"[^>]*data-tooltip-html="([^"]*)"', block)
        if not rev_match:
            rev_match = re.search(r'data-tooltip-html="([^"]*)"[^>]*class="search_review_summary\s+([^"]*)"', block)
            if rev_match:
                review_sentiment_class = rev_match.group(2).strip()
                tooltip_raw = rev_match.group(1)
            else:
                review_sentiment_class = "none"
                tooltip_raw = ""
        else:
            review_sentiment_class = rev_match.group(1).strip()
            tooltip_raw = rev_match.group(2)

        review_summary, positive_pct, review_count = parse_review_tooltip(tooltip_raw)
        priority_score = compute_priority_score(discount_pct, positive_pct, review_count)

        savings_clp = (original_price - final_price) if (original_price and original_price > final_price) else 0

        games.append(
            {
                "app_id": app_id,
                "title": title,
                "url": url,
                "header_img": header_img,
                "capsule_img": capsule_img,
                "release_date": release_date,
                "discount_pct": discount_pct,
                "original_price_clp": original_price,
                "final_price_clp": final_price,
                "savings_clp": savings_clp,
                "review_summary": review_summary,
                "review_sentiment": review_sentiment_class,
                "positive_pct": positive_pct,
                "review_count": review_count,
                "priority_score": priority_score,
            }
        )

    return games


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def update_deals() -> dict[str, Any]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    previous_data = load_json(DEALS_JSON, {})
    previous_games = {g["app_id"]: g for g in previous_data.get("games", []) if "app_id" in g}
    history = load_json(HISTORY_JSON, {"snapshots": [], "price_log": {}})

    by_app_id: dict[int, dict[str, Any]] = {}
    errors: list[str] = []

    for feed in SEARCH_FEEDS:
        for page in range(feed["pages"]):
            start = page * PAGE_SIZE
            try:
                results_html = fetch_steam_search_page(feed["params"], start=start, count=PAGE_SIZE)
                parsed = parse_results_html(results_html)
                for game in parsed:
                    aid = game["app_id"]
                    if aid not in by_app_id:
                        game["sources"] = [feed["label"]]
                        by_app_id[aid] = game
                    else:
                        if feed["label"] not in by_app_id[aid]["sources"]:
                            by_app_id[aid]["sources"].append(feed["label"])
                time.sleep(0.2)
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
                errors.append(f"{feed['label']} p{page + 1}: {exc}")

    now = datetime.now()
    today_str = now.strftime("%Y-%m-%d")
    updated_iso = now.isoformat(timespec="seconds")
    updated_display = now.strftime("%d/%m/%Y %H:%M")

    # Comparar con corrida anterior y registrar historial de precios
    price_log: dict[str, list[dict[str, Any]]] = history.get("price_log", {})

    games_list: list[dict[str, Any]] = []
    for game in by_app_id.values():
        aid_str = str(game["app_id"])
        prev = previous_games.get(game["app_id"])
        if prev is None:
            game["price_trend"] = "new"
            game["prev_price_clp"] = None
        else:
            prev_price = prev.get("final_price_clp")
            game["prev_price_clp"] = prev_price
            if prev_price is not None and game["final_price_clp"] < prev_price:
                game["price_trend"] = "down"
            elif prev_price is not None and game["final_price_clp"] > prev_price:
                game["price_trend"] = "up"
            else:
                game["price_trend"] = "same"

        # Registrar punto del día en el historial del juego
        entries = price_log.get(aid_str, [])
        if entries and entries[-1].get("date") == today_str:
            entries[-1] = {
                "date": today_str,
                "price_clp": game["final_price_clp"],
                "discount_pct": game["discount_pct"],
            }
        else:
            entries.append(
                {
                    "date": today_str,
                    "price_clp": game["final_price_clp"],
                    "discount_pct": game["discount_pct"],
                }
            )
        price_log[aid_str] = entries[-30:]  # Últimos 30 días
        game["days_tracked"] = len(price_log[aid_str])
        games_list.append(game)

    # Ordenar por prioridad descendente, luego descuento, luego reseñas positivas
    games_list.sort(
        key=lambda g: (
            g["priority_score"],
            g["discount_pct"],
            g["positive_pct"] or 0,
            g["review_count"] or 0,
        ),
        reverse=True,
    )

    # Si hubo error total de red y ya había datos previos, no sobrescribir con vacío
    if not games_list and previous_data.get("games"):
        previous_data["errors"] = errors
        return previous_data

    # Estadísticas resumen
    total_games = len(games_list)
    max_discount = max((g["discount_pct"] for g in games_list), default=0)
    gems_count = sum(
        1
        for g in games_list
        if g["discount_pct"] >= 30 and (g["positive_pct"] or 0) >= 85 and (g["review_count"] or 0) >= 200
    )
    avg_discount = round(sum(g["discount_pct"] for g in games_list) / total_games, 1) if total_games else 0.0
    avg_price = round(sum(g["final_price_clp"] for g in games_list) / total_games) if total_games else 0
    min_price = min((g["final_price_clp"] for g in games_list), default=0)

    snapshot = {
        "date": today_str,
        "updated_at": updated_display,
        "total_games": total_games,
        "max_discount": max_discount,
        "gems_count": gems_count,
        "avg_discount": avg_discount,
        "avg_price_clp": avg_price,
        "min_price_clp": min_price,
        "top_game": games_list[0]["title"] if games_list else "",
    }

    snapshots: list[dict[str, Any]] = history.get("snapshots", [])
    if snapshots and snapshots[-1].get("date") == today_str:
        snapshots[-1] = snapshot
    else:
        snapshots.append(snapshot)
    snapshots = snapshots[-30:]

    history["snapshots"] = snapshots
    history["price_log"] = price_log
    HISTORY_JSON.write_text(json.dumps(history, ensure_ascii=False, indent=2), encoding="utf-8")

    payload = {
        "updated_at_iso": updated_iso,
        "updated_at_display": updated_display,
        "date": today_str,
        "region": "Chile (CLP$)",
        "currency": "CLP$",
        "summary": {
            "total_games": total_games,
            "max_discount": max_discount,
            "gems_count": gems_count,
            "avg_discount": avg_discount,
            "avg_price_clp": avg_price,
            "min_price_clp": min_price,
        },
        "snapshots": snapshots,
        "errors": errors,
        "games": games_list,
    }

    DEALS_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    DEALS_JS.write_text(
        "window.STEAM_DEALS_DATA = " + json.dumps(payload, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )

    return payload


if __name__ == "__main__":
    print("Actualizando ofertas de Steam Chile...")
    result = update_deals()
    summary = result["summary"]
    print(
        f"Listo ({result['updated_at_display']}): "
        f"{summary['total_games']} juegos | "
        f"Máx. descuento: -{summary['max_discount']}% | "
        f"Joyas (>=30% desc. y >=85% reseñas): {summary['gems_count']}"
    )
    if result["errors"]:
        print("Advertencias:", "; ".join(result["errors"]), file=sys.stderr)
