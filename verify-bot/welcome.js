require("dotenv").config();
const { Client, GatewayIntentBits, Events, EmbedBuilder } = require("discord.js");

const WELCOME_CHANNEL_ID = process.env.WELCOME_CHANNEL_ID || "1584461052605763725";
const VERIFY_URL = process.env.VERIFY_URL || "https://craftcode-website.pages.dev/verify/start";
const WEBSITE_URL = process.env.WEBSITE_URL || "https://craftcode-website.pages.dev/";

function buildWelcome(member) {
  const name = member.displayName || member.user?.username || "miembro";
  const embed = new EmbedBuilder()
    .setTitle(`¡Bienvenido/a, ${name}! 🎉`)
    .setDescription(
      [
        `¡Felicidades por unirte a la comunidad **CraftCode**, <@${member.id}>! 🎉`,
        "",
        "Aquí creamos código con IA, compartimos proyectos y te ayudamos a empezar.",
      ].join("\n"),
    )
    .setColor(0xf4a15b)
    .addFields(
      {
        name: "🚀 Primeros pasos",
        value: [
          `1. **Regístrate en la web** con Discord en ${VERIFY_URL} y recibe el rol Registrado.`,
          `2. **Descarga CraftCode** en ${WEBSITE_URL}.`,
          "3. **Cuéntanos qué estás construyendo** en el chat del servidor.",
        ].join("\n"),
      },
      {
        name: "💡 Consejo",
        value: "CraftCode incluye Auto Free con Nvidia, dictado por voz, diagramas y Discord RPC. Pregunta si necesitas ayuda.",
      },
    )
    .setFooter({ text: "CraftCode · Bienvenida" })
    .setTimestamp();

  const avatar = member.user?.displayAvatarURL?.({ size: 128 });
  if (avatar) embed.setThumbnail(avatar);

  return { content: `<@${member.id}>`, embeds: [embed] };
}

function buildDirectWelcome(member) {
  const name = member.displayName || member.user?.username || "miembro";
  const embed = new EmbedBuilder()
    .setTitle(`¡Bienvenido/a a CraftCode, ${name}!`)
    .setDescription(
      [
        `Gracias por unirte al Discord de **CraftCode**, <@${member.id}>.`,
        "",
        "Estos son tus primeros pasos:",
      ].join("\n"),
    )
    .setColor(0xf4a15b)
    .addFields(
      { name: "1 · Regístrate con Discord", value: `Entra en ${VERIFY_URL}, inicia sesión con Discord y recibe el rol Registrado.` },
      { name: "2 · Descarga CraftCode", value: `Windows x64 en ${WEBSITE_URL}` },
      { name: "3 · Elige tus roles", value: "Pasa por #roles y elige tus intereses." },
      { name: "4 · ¿Necesitas ayuda?", value: "Abre un ticket privado en #abrir-ticket y el staff te responde." },
    )
    .setFooter({ text: "CraftCode · Bienvenida" })
    .setTimestamp();

  const avatar = member.user?.displayAvatarURL?.({ size: 128 });
  if (avatar) embed.setThumbnail(avatar);

  return { embeds: [embed] };
}

async function sendWelcome(client, member, channelId = WELCOME_CHANNEL_ID) {
  let channel = await client.channels.fetch(channelId).catch(() => null);
  if ((!channel || !channel.isTextBased()) && member.guild) {
    // Fallback: use the #bienvenida channel created by the server setup.
    channel = member.guild.channels.cache.find((item) => item.isTextBased?.() && item.name === "bienvenida") ?? null;
  }
  if (!channel || !channel.isTextBased()) {
    console.error(`Canal de bienvenida ${channelId} no encontrado o no es de texto`);
    return false;
  }
  await channel.send(buildWelcome(member));
  return true;
}

/** Sends the welcome embed by DM. Fails silently when the member has DMs closed. */
async function sendDirectWelcome(member) {
  if (!member?.user || member.user.bot) return false;
  try {
    await member.send(buildDirectWelcome(member));
    return true;
  } catch {
    return false;
  }
}

/** Sends the congrats message and the private welcome every time a member joins the server. */
function registerWelcome(client, channelId = WELCOME_CHANNEL_ID) {
  client.on(Events.GuildMemberAdd, (member) => {
    void sendWelcome(client, member, channelId)
      .then((ok) => {
        if (ok) console.log(`Bienvenida enviada a ${member.user?.tag ?? member.id}`);
      })
      .catch((error) => console.error("No se pudo enviar la bienvenida", error));
    void sendDirectWelcome(member).then((ok) => {
      if (ok) console.log(`DM de bienvenida enviado a ${member.user?.tag ?? member.id}`);
    });
  });
}

async function main() {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    console.error("Falta DISCORD_BOT_TOKEN en .env");
    process.exit(1);
  }

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  });

  registerWelcome(client);

  client.once(Events.ClientReady, (c) => {
    console.log(`Bot de bienvenida conectado como ${c.user.tag}`);
  });

  client.on(Events.Error, (err) => console.error("Error del cliente", err));

  await client.login(token).catch((error) => {
    console.error("No se pudo iniciar sesión. Activa Server Members Intent en el portal de Discord.", error);
    process.exit(1);
  });
}

if (require.main === module) void main();

module.exports = { buildWelcome, buildDirectWelcome, registerWelcome, sendWelcome, sendDirectWelcome };
