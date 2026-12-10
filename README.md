# VidaaTube

YouTube para TVs y proyectores **VIDAA**, sin anuncios y con **SponsorBlock**.

La app se abre desde GitHub y una **Raspberry Pi** en tu casa (el "puente") le pide los videos a YouTube.
Lo preparas una vez; después solo prendes la Raspberry y abres VidaaTube desde el menú de la TV.

## Qué necesitas

- Una TV o proyector con VIDAA.
- Una Raspberry Pi 3 o más nueva, con una microSD de 8 GB o más y, de preferencia, cable de red al módem.
- Una cuenta gratis en [duckdns.org](https://www.duckdns.org) (entras con Google o GitHub).

## Instalación (una sola vez)

### 1. Grabar la microSD (en tu computadora)

1. Instala y abre **Raspberry Pi Imager** ([raspberrypi.com/software](https://www.raspberrypi.com/software/)).
2. Elige tu Raspberry, el sistema **Raspberry Pi OS Lite (64-bit)** (dentro de *Raspberry Pi OS (other)*) y tu microSD.
3. En **Editar ajustes**:
   - Nombre del equipo: `vidaatube`
   - Usuario: `vidaatube`, con la contraseña que quieras
   - Wi-Fi: solo si no usas cable
   - En **Servicios**: activa **SSH** con contraseña
4. Graba, pon la microSD en la Raspberry, conéctala y préndela. Espera 2 minutos.

### 2. Crear tu nombre en DuckDNS

En [duckdns.org](https://www.duckdns.org) escribe un subdominio (por ejemplo `mi-vidaatube`), presiona
**add domain** y copia el **token** de arriba. No lo compartas.

### 3. Instalar el puente en la Raspberry

Desde la terminal de tu computadora entra a la Raspberry:

```
ssh vidaatube@vidaatube.local
```

Ya dentro, pega estos comandos uno por uno:

```
sudo apt update
```
```
sudo apt install -y git python3-venv
```
```
git clone https://github.com/Daglitch17/vidaa-tube.git ~/vidaa-tube
```
```
python3 -m venv ~/vidaatube-env
```
```
~/vidaatube-env/bin/pip install -U "yt-dlp[default]" deno
```

Y el último, con tu subdominio y tu token (tarda unos 3 minutos):

```
bash ~/vidaa-tube/bridge/https.sh mi-vidaatube TU-TOKEN
```

Al terminar dice **Todo bien** y la dirección de tu puente: `https://mi-vidaatube.duckdns.org:8787`.

### 4. Abrir VidaaTube en la TV

1. En el **Navegador** de la TV abre `https://daglitch17.github.io/vidaa-tube/`
2. En **Ajustes → Fuente de videos → Dirección del puente** escribe `https://mi-vidaatube.duckdns.org:8787`
3. En **Ajustes → Instalar en la TV → Instalar en el menú de apps** elige **Instalar**.
4. Opcional: en **Ajustes → Cuenta de YouTube → Iniciar sesión** aparece un código; escríbelo en
   `youtube.com/activate` desde tu celular para ver tus suscripciones y recomendaciones.
5. Apaga la TV y desconéctala 10 segundos. VidaaTube ya aparece en el menú.

## Uso diario

1. Prende la Raspberry.
2. Abre **VidaaTube** desde el menú de la TV.

Si la abres antes de que la Raspberry termine de prender, espera: la app se conecta sola en cuanto responde.

## Control

| Tecla | Listas | Video |
|---|---|---|
| Flechas | moverse | ◀ ▶ adelantar con vista previa · ▲ capítulos |
| OK | abrir | ir al punto elegido · pausa |
| Atrás | volver | cancelar el salto · ocultar controles · salir |
| 0–9 | escribir números | saltar al 0 %, 10 % … 90 % |

## Funciones

- Sin anuncios y con SponsorBlock.
- Tu cuenta de YouTube (opcional): suscripciones, recomendaciones, Ver más tarde, listas, Me gusta e historial.
  La sesión se guarda en la Raspberry, no en la TV.
- Listas de reproducción, transmisiones en vivo, subtítulos, velocidad y calidad.
- "No me gusta" (Return YouTube Dislike) y títulos más claros (DeArrow).
- Temas oscuro, claro o negro, y colores y tamaños a tu gusto.

## Si algo falla

- **La TV no abre la dirección del puente:** en la TV, en **Configuración → Red**, pon el DNS manual `1.1.1.1`.
  Algunos módems bloquean los nombres que apuntan a tu casa.
- **"Confirma que no eres un bot":** es un bloqueo temporal de YouTube a tu conexión; suele quitarse solo en unas horas.
- **Ver qué está haciendo el puente** (en la Raspberry): `journalctl -u vidaatube -f`
- **Actualizar** (en la Raspberry): `cd ~/vidaa-tube && git pull && sudo systemctl restart vidaatube`
- **Cambiaste la dirección del puente:** vuelve a instalar desde **Ajustes → Instalar en la TV**.

## En una computadora en lugar de la Raspberry

```
python bridge/vidaatube.py
```

Abre en el Navegador de la TV la dirección que aparece (por ejemplo `http://192.168.1.50:8787`) y deja la terminal
abierta mientras la uses. Con `--mock` funciona sin internet, con videos de prueba.

## Pruebas

```
python -m pytest bridge/tests
node tests/sponsorblock.test.js
```

Con `python bridge/vidaatube.py --mock --port 8790` abierto, los `tests/e2e_*.py` prueban la app en Chrome.

## Licencia

GPL-3.0. Usa código o ideas de ReVanced, Playtube, Shaka Player (Apache-2.0) y datos de SponsorBlock,
Return YouTube Dislike y DeArrow. No está afiliado a Google, YouTube ni Hisense.
