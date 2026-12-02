# STRIKE ZONE — Acode Edition

This edition is adapted so the **game client can be opened and previewed in Acode on Android**.

## Open the game in Acode
1. Download and extract `strike_zone_acode.zip`.
2. In Acode, open the extracted `public` folder.
3. Open `index.html`.
4. Tap Acode's Preview button (or use its browser preview).
5. In the game's **MULTIPLAYER SERVER** field, enter the HTTPS URL of your running Strike Zone server.
6. Choose a mode and team size, then tap **FIND MATCH**.

The client loads Three.js and the Socket.IO client from public CDNs, so the phone needs internet access.

## Important: Acode runs the client, not the multiplayer server
Acode is a code editor/previewer. It does not normally run the Node.js + Socket.IO backend by itself. For real multiplayer:
- Run `server.js` on a Node.js host that supports WebSockets, or
- Run it separately in Termux on Android if you have Node.js installed there.

### Start the server on a computer or Node host
1. Open a terminal in the folder containing `server.js`.
2. Run `npm install`.
3. Set `ADMIN_PASSWORD` to a long private password.
4. Run `npm start`.
5. Use the host's HTTPS address in Acode's server field.

Windows PowerShell:
`$env:ADMIN_PASSWORD="your-private-password"; npm start`

macOS/Linux:
`ADMIN_PASSWORD="your-private-password" npm start`

## Acode preview notes
- If the preview is loaded as a local file, the browser still needs internet for the CDN libraries.
- Multiplayer and admin login will not work until a server is online and its URL is entered.
- Do not enter an admin password into a server you do not own or trust.
- This is an original MW3-inspired prototype, not a copy of MW3 assets or code.
