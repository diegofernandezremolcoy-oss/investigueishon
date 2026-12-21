# Cotizador Chile — Panel en Vivo

Panel web local que cotiza productos en tiendas chilenas (Falabella, Paris, ABC, Hites, Mercado Libre y más a través de Knasta + consulta directa a Hites) y se actualiza automáticamente cada cierto tiempo.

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
