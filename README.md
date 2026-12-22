# Cotizador Chile — Panel en Vivo

Panel web local que cotiza productos en tiendas, tecnología y supermercados de Chile:
- **Retail y Vestuario**: Falabella Directo (`__NEXT_DATA__` con precios CMR/Internet/Normal), Knasta (Paris, Ripley, ABC, Mercado Libre, Dafiti, Lider), Hites Directo, Bata CL, VTEX Chile (Levi's, Ferouch, The Line, Reebok) y Shopify Chile (Block Store, Lippi, Kaya Unite).
- **Tecnología y Electro**: Conector al ecosistema **SoloTodo** (130+ tiendas chilenas activas como PC Factory, SP Digital, Winpy, Centrale, Ripley, Paris, Abcdin, etc.).
- **Supermercados**: Conectores directos a **Jumbo** y **Santa Isabel** + Tottus/Lider.
- **Extractor universal y seguridad**: Motor `JSON-LD` / `Microdata` / `OpenGraph` sin dependencias de terceros, con cliente HTTP resiliente y protección anti-SSRF y anti-XSS.

## Cómo iniciar

```powershell
node server.mjs
```

Luego abre en tu navegador: **http://localhost:3456**

## Funciones principales

- **Actualización automática configurable**: cada 5, 15, 30 o 60 minutos (o pausa/reanudación manual y botón **Actualizar ahora**).
- **Productos incluidos por defecto**:
  - `Jeans Azul`
  - `Zapatillas de Calle` (`zapatillas urbanas` + `zapatillas de calle`)
- **Agregar o quitar productos**: desde la barra superior del panel (`+ Agregar producto`).
- **Historial de precios**: guarda cada actualización en `data/history.json` y grafica la evolución del precio mínimo y promedio.
- **Filtros**: por tienda, marca/modelo, orden por menor precio o mayor descuento, y filtro de solo ofertas.
