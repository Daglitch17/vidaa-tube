# VidaaTube

Cliente de YouTube para TVs y proyectores **VIDAA**, sin anuncios y con **SponsorBlock**.

## Usarlo

En una computadora de la misma red que la TV:

```
python bridge/vidaatube.py
```

Abre en el **Navegador** de la TV la dirección que aparece (por ejemplo `http://192.168.1.50:8787`).
Si no carga, abre el puerto: `sudo ufw allow 8787/tcp`.

Deja la terminal abierta mientras uses la app. Para probarla sin YouTube: `python bridge/vidaatube.py --mock`.

## Instalarla como app

En el navegador de la TV la app se maneja con cursor. Instalada en el menú de apps se maneja con las flechas.

1. Ejecuta `sudo python bridge/instalar.py`.
2. En la TV, pon como **DNS manual** la IP que muestra el instalador.
3. En el Navegador de la TV entra a `https://vidaahub.com`, acepta el aviso del certificado y elige **Instalar VidaaTube**.
4. Regresa el DNS a automático y desconecta la TV 10 segundos.

Antes de instalar se guarda una copia de la lista de apps de la TV en `respaldos-tv/`.
**Restaurar la lista original** la deja como estaba.

## Control

| Tecla | Listas | Video |
|---|---|---|
| Flechas | moverse | mostrar controles, adelantar o retroceder 10 s |
| OK | abrir | pausa o reproducir |
| Atrás | volver | ocultar controles, luego salir |
| 0–9 | escribir números | saltar al 0 %, 10 % … 90 % |

En el video también hay botones para volver, subtítulos, velocidad y calidad.
En **Ajustes → Probar el control** se ve el código de cada tecla.

## Pruebas

```
python -m pytest bridge/tests
node tests/sponsorblock.test.js
```

## Licencia

GPL-3.0. Usa código o ideas de ReVanced, Playtube, Shaka Player (Apache-2.0) y datos de SponsorBlock.
No está afiliado a Google, YouTube ni Hisense.
