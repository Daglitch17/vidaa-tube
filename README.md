# VidaaTube

YouTube para TVs y proyectores **VIDAA**, sin anuncios y con **SponsorBlock**.
La app se abre desde GitHub y una **Raspberry Pi** en tu casa le pide los videos a YouTube.

**Necesitas:** una Raspberry Pi 3 o más nueva con microSD y cable de red, y un subdominio gratis de
[duckdns.org](https://www.duckdns.org).

## Instalación (una sola vez)

**1. La microSD.** Con [Raspberry Pi Imager](https://www.raspberrypi.com/software/) graba
**Raspberry Pi OS Lite (64-bit)**. En **Editar ajustes** pon nombre `vidaatube`, usuario `vidaatube` y activa **SSH**.
Pon la microSD en la Raspberry, conéctala al módem y préndela.

**2. DuckDNS.** Crea un subdominio (por ejemplo `mi-vidaatube`) y copia tu **token**.

**3. La Raspberry.** Desde tu computadora entra con `ssh vidaatube@vidaatube.local` y pega:

```
sudo apt update && sudo apt install -y git python3-venv
git clone https://github.com/Daglitch17/vidaa-tube.git ~/vidaa-tube
python3 -m venv ~/vidaatube-env && ~/vidaatube-env/bin/pip install -U "yt-dlp[default]" deno
```

Luego, con tu subdominio y tu token:

```
bash ~/vidaa-tube/bridge/https.sh mi-vidaatube TU-TOKEN
```

**4. La TV.** Abre `https://daglitch17.github.io/vidaa-tube/` en el Navegador y en **Ajustes**:

- **Puente:** escribe `https://mi-vidaatube.duckdns.org:8787`
- **Instalar en la TV:** elige **Instalar**
- **Cuenta de YouTube** (opcional): inicia sesión con el código que aparece

Apaga la TV y desconéctala 10 segundos: VidaaTube ya está en el menú.

## Uso

Prende la Raspberry y abre **VidaaTube** desde el menú de la TV.

- **Desde el celular:** en **Ajustes › Desde el celular** escanea el código QR. Pega un link de YouTube o escribe qué
  buscar, y se abre en la TV. En Android, instala esa página (menú ⋮ › Instalar app) y aparece en **Compartir** de la
  app de YouTube.
- **Perfiles:** en **Ajustes › Perfil** agrega uno por persona, cada uno con su historial, canales, ajustes y cuenta
  de YouTube. Al abrir la app pregunta quién está viendo.

En **Ajustes › Idioma y país** eliges cualquiera de los idiomas y países de YouTube: cambian los títulos, la
búsqueda, los subtítulos, el audio doblado y lo popular. Los menús vienen en español, inglés, portugués, francés,
alemán, italiano y danés (en los demás idiomas, en inglés).

## Si algo falla

En la Raspberry:

- Ver qué falla: `bash ~/vidaa-tube/bridge/revisar.sh`
- Actualizar: `cd ~/vidaa-tube && git pull && sudo systemctl restart vidaatube`

Si la TV no encuentra el puente, pon el DNS de la TV en `1.1.1.1` (Configuración → Red).

## Licencia

GPL-3.0. Usa ideas o código de ReVanced, Playtube, Shaka Player, qrcode-generator (MIT), la fuente Roboto (SIL OFL), SponsorBlock,
Return YouTube Dislike y DeArrow. No está afiliado a Google, YouTube ni Hisense.

Pruebas: `python -m pytest bridge/tests`, `node tests/sponsorblock.test.js` y `node tests/i18n.test.js`; con
`python bridge/vidaatube.py --mock --port 8790` abierto, `tests/e2e_*.py` prueban la app en Chrome.
