require("dotenv").config();
const { Client, GatewayIntentBits, Events, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const TOKEN = process.env.DISCORD_BOT_TOKEN;
const ANNOUNCE_CHANNEL_ID = process.env.VERIFY_CHANNEL_ID || "1582600251573805327";
const VERIFY_URL = process.env.VERIFY_URL || "https://craftcode-website.pages.dev/verify/start";

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function postAnnouncement() {
  if (!client.isReady()) return;
  const channel = await client.channels.fetch(ANNOUNCE_CHANNEL_ID).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    console.error(`Channel ${ANNOUNCE_CHANNEL_ID} not found or not text-based`);
    return;
  }
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel("Verificarme")
      .setStyle(ButtonStyle.Link)
      .setURL(VERIFY_URL),
  );
  await channel.send({
    content: "**Verificación de cuenta**\nHaz clic en el botón para verificar tu cuenta y acceder al servidor.",
    components: [row],
  });
  console.log("Announcement posted");
}

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  await postAnnouncement();
});

client.on(Events.Error, (err) => console.error("Client error", err));

if (TOKEN) client.login(TOKEN);
else console.error("Missing DISCORD_BOT_TOKEN");