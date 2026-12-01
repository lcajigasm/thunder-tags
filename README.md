# Thunder Tags

[![Build](https://github.com/lcajigasm/thunder-tags/actions/workflows/build.yml/badge.svg)](https://github.com/lcajigasm/thunder-tags/actions/workflows/build.yml)

Extensión para **Thunderbird** que trae las **etiquetas de Gmail** al cliente de correo: las muestra en la lista de mensajes y en cada correo, y permite **crearlas, editarlas, eliminarlas y asignarlas** sin salir de Thunderbird.

**[⬇ Descargar la última versión (.xpi)](https://github.com/lcajigasm/thunder-tags/releases/latest/download/thunder-tags.xpi)**

## Qué hace

- **Ver las etiquetas en la lista de mensajes y en el correo.** Cada etiqueta de Gmail se refleja como una etiqueta (*tag*) nativa de Thunderbird con su color, así que aparece en la columna «Etiquetas» de la lista, en la cabecera del mensaje, y sirve para el filtro rápido, las búsquedas y las carpetas guardadas.
- **Asignar y quitar etiquetas**, de tres formas:
  - el botón **Etiquetas** de la cabecera del mensaje (o de la barra principal, para la selección de la lista), con buscador;
  - el menú contextual **Etiquetas de Gmail** de la lista de mensajes, también con varios mensajes seleccionados;
  - las etiquetas nativas de Thunderbird (menú *Mensaje → Etiqueta*, atajos de teclado…): el cambio se envía a Gmail.
- **Crear etiquetas** desde el propio buscador (escribe un nombre nuevo y pulsa Intro) o desde la página de opciones, incluidas las anidadas (`Padre/Hija`).
- **Editar etiquetas**: renombrar, cambiar el color (paleta oficial de Gmail) y eliminar.
- **Sincronización en los dos sentidos.** Lo que cambies en Gmail (web, móvil, filtros) llega a Thunderbird en la siguiente sincronización, y al revés.
- **Varias cuentas** de Gmail o Google Workspace a la vez.
- Interfaz en español e inglés.

## Requisitos

- Thunderbird **128 o posterior**.
- Una cuenta de Gmail o Google Workspace configurada en Thunderbird por **IMAP**.

## Instalación

1. Descarga [`thunder-tags.xpi`](https://github.com/lcajigasm/thunder-tags/releases/latest/download/thunder-tags.xpi) (si el navegador intenta instalarlo, usa *clic derecho → Guardar enlace como…*).
2. En Thunderbird abre **Herramientas → Complementos y temas**.
3. Pulsa el engranaje ⚙ → **Instalar complemento desde archivo…** y elige el `.xpi` (o arrástralo a esa ventana).
4. Acepta los permisos. Se abrirá la página de opciones de la extensión.

## Configuración

### 1. Conectar la cuenta

En la página de opciones, pulsa **Conectar con Gmail** junto a tu cuenta y autoriza el acceso en la ventana de Google. No hay nada más que configurar.

Google mostrará la pantalla **«Google no ha verificado esta aplicación»**, porque la extensión no ha pasado su proceso de verificación. Pulsa **Avanzado → Ir a Thunder Tags** para continuar. La aplicación admite un máximo de 100 usuarios; si se alcanza, usa un [cliente OAuth propio](#cliente-oauth-de-google).

Empieza entonces la primera sincronización. Con muchos mensajes etiquetados puede tardar unos minutos; el progreso se ve en la misma página.

> **Si aparece «Antes de conectar, indica más abajo tu cliente OAuth de Google»**, el paquete que has instalado no lleva un cliente OAuth integrado (por ejemplo, porque lo has compilado tú). Sigue [Cliente OAuth de Google](#cliente-oauth-de-google) y pega el ID y el secreto en la sección «Cliente OAuth propio».

### 2. Mostrar la columna de etiquetas


Si no la ves en la lista de mensajes: clic en el selector de columnas de la cabecera de la lista → **Etiquetas**.

## Uso

| Quiero… | Cómo |
| --- | --- |
| Ver las etiquetas de un correo | Columna «Etiquetas» de la lista y cabecera del mensaje |
| Poner o quitar una etiqueta | Botón **Etiquetas** del mensaje, o clic derecho en la lista → **Etiquetas de Gmail** |
| Etiquetar varios correos | Selecciónalos y usa el menú contextual o el botón **Etiquetas** de la barra principal |
| Crear una etiqueta | Escribe el nombre en el buscador del botón **Etiquetas** y pulsa Intro, o en Opciones → Etiquetas |
| Renombrar, colorear o eliminar | Opciones → Etiquetas |
| Forzar una sincronización | Opciones → Cuentas → **Sincronizar ahora** |

### Ajustes

- **Sincronizar cada (minutos)**: frecuencia con que se consultan los cambios hechos en Gmail (por defecto, 5). También se sincroniza al llegar correo nuevo.
- **Máx. mensajes por etiqueta**: cuántos mensajes (los más recientes) se sincronizan por etiqueta (por defecto, 3000; `0` = todos).
- **Enviar a Gmail los cambios hechos con las etiquetas nativas**: desactívalo si prefieres que solo cuenten los cambios hechos desde los menús de la extensión.

## Cómo funciona

- Thunderbird no expone las etiquetas de Gmail a las extensiones, así que Thunder Tags usa la **API REST de Gmail** con OAuth 2.0 (código de autorización + PKCE) y el permiso `gmail.modify`.
- En cada sincronización pide a Gmail qué mensajes tiene cada etiqueta y casa cada mensaje con el de Thunderbird por su cabecera `Message-ID`. Solo se consultan a fondo los mensajes que aún no conoce, por lo que las sincronizaciones posteriores son ligeras.
- Cada etiqueta de Gmail se corresponde con una etiqueta de Thunderbird cuya clave empieza por `gml_`. La extensión **solo toca esas**: tus etiquetas propias de Thunderbird se respetan. Si ya tenías una etiqueta con el mismo nombre que una de Gmail, la de Gmail se crea como «Nombre (Gmail)».
- Solo se sincronizan las etiquetas de usuario; las de sistema (Recibidos, Enviados, Destacados…) ya las muestra Thunderbird como carpetas o marcas.

## Privacidad

Política completa en [`PRIVACY.md`](PRIVACY.md). En resumen:

- La extensión solo se comunica con `gmail.googleapis.com` y `oauth2.googleapis.com`. No hay servidores intermedios ni telemetría.
- De cada mensaje se lee únicamente su identificador, su cabecera `Message-ID` y sus etiquetas; nunca el contenido.
- Los tokens de acceso (y el cliente OAuth propio, si lo indicas) se guardan en el almacenamiento local de la extensión, dentro de tu perfil de Thunderbird. Al **desconectar** una cuenta se revoca el token y se borran sus datos.

## Limitaciones conocidas

- Thunderbird admite un único color por etiqueta: se usa el de fondo de Gmail (o el del texto si el fondo es muy claro).
- Los cambios hechos en Gmail tardan en verse hasta la siguiente sincronización.
- En las etiquetas con más mensajes que el límite configurado, los mensajes más antiguos no se etiquetan y no se detecta que se les quite la etiqueta desde Gmail.
- Al eliminar una etiqueta por la API no se eliminan sus subetiquetas.
- Solo cuentas IMAP.

## Cliente OAuth de Google

La extensión habla con la API de Gmail, y Google exige que cada aplicación se identifique con un cliente OAuth. Hay dos formas de aportarlo:

- **Integrado en el paquete** (lo normal): quien publica la extensión lo crea una vez y el build lo incluye, así los usuarios solo pulsan «Conectar con Gmail».
- **Propio de cada usuario**: en Opciones → «Usar un cliente OAuth propio (avanzado)». Tiene prioridad sobre el integrado.

En ambos casos el cliente se crea igual:

1. Entra en [console.cloud.google.com](https://console.cloud.google.com/) y **crea un proyecto**.
2. En **APIs y servicios → Biblioteca**, busca **Gmail API** y pulsa **Habilitar**.
3. En **APIs y servicios → Pantalla de consentimiento de OAuth** configura la aplicación y añade el permiso `https://www.googleapis.com/auth/gmail.modify`:
   - **Interno** (Google Workspace): solo podrán conectarse las cuentas de tu organización, sin avisos ni límites.
   - **Externo**: sirve para cualquier cuenta de Google. Pasa la aplicación a **En producción** para que la autorización no caduque cada 7 días. Mientras Google no verifique la aplicación, al conectar se muestra un aviso de «aplicación no verificada» y hay un máximo de 100 usuarios; quitar ese límite exige la verificación de Google para permisos restringidos.
   - Para publicar una aplicación externa, Google pide además una URL de página principal y otra de política de privacidad, con su dominio en «Dominios autorizados». Sirven la del repositorio y la de [`PRIVACY.md`](PRIVACY.md), con `github.com` como dominio.
   - El permiso no aparece en el buscador: pégalo en «Agregar permisos manualmente».
4. En **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**, elige el tipo **App de escritorio**.
5. Copia el **ID de cliente** y el **secreto de cliente**.

### Integrarlo en el paquete

El build lee las variables `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` y las incluye en el `.xpi`; no se guardan en el repositorio.

- **En el CI**: créalas como *secrets* del repositorio.

  ```bash
  gh secret set GOOGLE_CLIENT_ID
  ```

  ```bash
  gh secret set GOOGLE_CLIENT_SECRET
  ```

- **En local**: ponlas en un fichero `.env` (ignorado por git) en la raíz del proyecto.

Un cliente recién creado puede tardar desde unos minutos hasta unas horas en estar operativo: un error de OAuth justo después de crearlo puede deberse solo a eso.

Ten en cuenta que cualquiera que descargue el `.xpi` puede leer esas credenciales. Google lo contempla para los clientes de tipo «App de escritorio», cuyo secreto no se considera confidencial: no dan acceso a ningún buzón sin que su dueño lo autorice.

## Desarrollo

No hay dependencias ni paso de compilación: es JavaScript plano (Manifest V3).

```bash
npm run check   # sintaxis, manifest y traducciones
npm run build   # genera dist/thunder-tags-<versión>.xpi
```

Para probar sin empaquetar: **Herramientas → Herramientas de desarrollo → Depurar complementos → Cargar complemento temporal…** y elige `manifest.json`.

```
manifest.json
background.js        eventos, menú contextual y mensajes de la interfaz
src/oauth.js         flujo OAuth 2.0 con PKCE
src/credentials.js   cliente OAuth integrado (lo rellena el build)
src/gmail.js         cliente de la API de Gmail
src/engine.js        caché, sincronización y etiquetas de Thunderbird
popup/               ventana del botón «Etiquetas»
options/             página de opciones
shared/              utilidades y estilos comunes
_locales/            traducciones (es, en)
```

### Publicar una versión

El workflow [`build.yml`](.github/workflows/build.yml) valida y empaqueta la extensión en cada *push* (el `.xpi` queda como artefacto de la ejecución). Al subir una etiqueta `vX.Y.Z` crea además una *release* con el `.xpi` adjunto:

1. Actualiza `version` en `manifest.json`.
2. `git tag vX.Y.Z && git push --tags` (la etiqueta debe coincidir con la versión).

## Licencia

[MIT](LICENSE)
