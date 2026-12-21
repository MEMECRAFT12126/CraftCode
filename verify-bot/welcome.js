require("dotenv").config();
const { Client, GatewayIntentBits, ChannelType } = require("discord.js");

const TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = "1582045372056997930";
const ANNOUNCE_CHANNEL_ID = "1582600253951975444";
const WELCOME_CHANNEL_NAME = "welcome";
const VERIFY_URL = process.env.VERIFY_URL || "https://craftcode-website.pages.dev/verify/start";

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const welcomeMessage = `
# 🎉 ¡CraftCode ya está funcionando!

CraftCode está listo en este servidor y funciona con **API free (modelos gratuitos)**.

## 🔑 Genera tus claves de API (gratis)

Crea tus claves (una por proveedor). Estas son gratuitas:

- **Google (Gemini):** https://makersuite.google.com/app/apikey
- **Groq:** https://console.groq.com/keys
- **OpenRouter:** https://openrouter.ai/settings/keys (modelos gratuitos)

> Cada clave es personal y solo tú debes usarla. No compartas tus claves.

## 📋 Pasos para empezar

1. **Verifica tu cuenta:** usa el botón "Verificarme" del anuncio de verificación para obtener el rol y acceder a los canales.
2. **Genera tus claves:** entra a los links de arriba y crea una clave por cada proveedor gratuito que quieras usar.
3. **Configura CraftCode:** abre CraftCode, ve a Ajustes → Proveedores/Modelos y pega tus claves de API.
4. **¡Empieza!** crea una sesión y empieza a chatear.

¿Problemas? Contacta al administrador del servidor.
`.trim();

client.once("ready", async (c) => {
  console.log(`Conectado como ${c.user.tag}`);
  const guild = c.guilds.cache.get(GUILD_ID);
  if (!guild) {
    console.error(`No se encontró el servidor ${GUILD_ID}`);
    process.exit(1);
  }

  let welcome = guild.channels.cache.find(
    (ch) => ch.name === WELCOME_CHANNEL_NAME && ch.type === ChannelType.GuildText,
  );
  if (!welcome) {
    welcome = await guild.channels.create({
      name: WELCOME_CHANNEL_NAME,
      type: ChannelType.GuildText,
      reason: "Canal de bienvenida de CraftCode",
    });
    console.log("Canal welcome creado:", welcome.id);
  } else {
    console.log("Canal welcome ya existe:", welcome.id);
  }

  const channel = guild.channels.cache.get(ANNOUNCE_CHANNEL_ID);
  if (!channel || !channel.isTextBased()) {
    console.error(`Canal de anuncio ${ANNOUNCE_CHANNEL_ID} no encontrado`);
    process.exit(1);
  }

  await channel.send({ content: welcomeMessage });
  console.log("Anuncio publicado en", channel.id);
  process.exit(0);
});

client.on("error", (err) => {
  console.error("Error del cliente", err);
  process.exit(1);
});

if (TOKEN) client.login(TOKEN);
else {
  console.error("Falta DISCORD_BOT_TOKEN en .env");
  process.exit(1);
}
