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

## En una Raspberry Pi (siempre prendida)

Con Raspberry Pi OS Lite (64-bit), de preferencia con cable de red:

```
sudo apt update && sudo apt install -y git python3-venv
git clone https://github.com/Daglitch17/vidaa-tube.git
python3 -m venv ~/vidaatube-env && ~/vidaatube-env/bin/pip install -U "yt-dlp[default]" deno
sudo bash vidaa-tube/bridge/servicio.sh
```

El último paso deja el puente corriendo siempre, también después de reiniciar, y muestra la dirección que se abre en
la TV. Para actualizar: `cd ~/vidaa-tube && git pull && sudo systemctl restart vidaatube`.

### La app desde GitHub y la Raspberry solo para los videos

La copia de GitHub (https) solo puede hablar con un puente en https. Crea un subdominio gratis en
[duckdns.org](https://www.duckdns.org) y, en la Raspberry:

```
bash ~/vidaa-tube/bridge/https.sh TU-SUBDOMINIO TU-TOKEN
```

El subdominio apunta a la Raspberry dentro de tu casa y el certificado de Let's Encrypt se renueva solo. En la TV
abre `https://TU-SUBDOMINIO.duckdns.org:8787/github`: lleva a la app de GitHub ya conectada a tu puente.

## Funciones

- Sin anuncios y con SponsorBlock.
- Tu cuenta de YouTube (opcional): suscripciones, recomendaciones, Ver más tarde, tus listas, Me gusta e historial.
  En **Ajustes → Cuenta de YouTube** la TV muestra un código que escribes en `youtube.com/activate` desde tu teléfono.
  La sesión se guarda en tu computadora (`cuenta.json`), no en la TV.
- Listas de reproducción y transmisiones en vivo.
- Conteo de "No me gusta" (Return YouTube Dislike) y títulos más claros con DeArrow.
- Apariencia: tema oscuro, claro o negro, color de la barra de progreso y de acento, tamaño de la interfaz,
  de las miniaturas y de los subtítulos.
- Adelantar como en la app de YouTube para TV: vista previa del punto al que vas, capítulos con imagen (▲)
  y Atrás para cancelar.

## Si YouTube pide confirmar que no eres un bot

Instala yt-dlp en la computadora y vuelve a abrir el puente. Lo usará cuando YouTube rechace al puente:

```
sudo pacman -S yt-dlp yt-dlp-ejs deno
```

Si sigue pasando, abre el puente con tu sesión de YouTube de Firefox:
`python bridge/vidaatube.py --cookies-navegador firefox`.

## YouTube sin anuncios, sin el puente (experimental)

Otra forma, como TizenTube en Samsung: la app oficial de YouTube para TV, con tu cuenta, y un inyector que le
quita los anuncios al abrirla. Solo hace falta el celular o la computadora unos segundos al abrir YouTube.

1. Una vez, en la TV: abre el **Navegador**, escribe `hisense://debug`, elige **debug_on** y apaga y prende la TV.
   Si no aparece ese menú, tu TV no tiene modo de depuración y esta forma no funciona.
2. En VidaaTube: **Ajustes → YouTube sin anuncios, sin el puente → Instalar**.
3. Corre el inyector en la misma red:
   - En la computadora: `python bridge/inyector.py` (o `python bridge/vidaatube.py --inyectar`).
   - En un celular Android: instala Termux (de F-Droid) y ahí
     `pkg install python git`, `git clone https://github.com/Daglitch17/vidaa-tube` y
     `python vidaa-tube/bridge/inyector.py`.
4. Abre **YouTube sin anuncios** en el menú de apps. Se recarga una vez y avisa «VidaaTube: YouTube sin anuncios».

`python bridge/inyector.py --diagnostico` dice qué encontró en la TV. En **Ajustes → ¿Puede esta TV usar VidaaTube
sin el puente?** la TV revisa si puede pedirle los videos a YouTube directo.
Mientras el modo de depuración esté activo, cualquiera en tu red puede controlar el navegador de la TV.

## Instalarla como app

En el navegador de la TV la app se maneja con cursor. Instalada en el menú de apps se maneja con las flechas.

Si la TV lo permite, la app ofrece instalarse sola: acepta el aviso **Instalar** o entra a
**Ajustes → Instalar en la TV**. No hace falta nada más.

Si tu TV no lo permite:

1. Ejecuta `sudo python bridge/instalar.py`.
2. En la TV, pon como **DNS manual** la IP que muestra el instalador.
3. En el Navegador de la TV entra a `https://vidaahub.com`, acepta el aviso del certificado y elige **Instalar VidaaTube**.
4. Regresa el DNS a automático y desconecta la TV 10 segundos.

Antes de instalar se guarda una copia de la lista de apps de la TV en `respaldos-tv/`.
**Restaurar la lista original** la deja como estaba.

## Control

| Tecla | Listas | Video |
|---|---|---|
| Flechas | moverse | mostrar controles; ◀ ▶ elegir a dónde ir (con vista previa), ▲ capítulos |
| OK | abrir | ir al punto elegido, o pausa y reproducir |
| Atrás | volver | cancelar el salto, ocultar controles, luego salir |
| 0–9 | escribir números | saltar al 0 %, 10 % … 90 % |

En el video también hay botones para volver, subtítulos, velocidad y calidad.
En **Ajustes → Probar el control** se ve el código de cada tecla.

## Pruebas

```
python -m pytest bridge/tests
node tests/sponsorblock.test.js
```

Con `python bridge/vidaatube.py --mock --port 8790` abierto, los `tests/e2e_*.py` prueban la app en Chrome.

## Licencia

GPL-3.0. Usa código o ideas de ReVanced, Playtube, Shaka Player (Apache-2.0) y datos de SponsorBlock,
Return YouTube Dislike y DeArrow.
No está afiliado a Google, YouTube ni Hisense.
