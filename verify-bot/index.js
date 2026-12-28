require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  Events,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  ApplicationCommandOptionType,
} = require("discord.js");
const { registerWelcome } = require("./welcome");
const { ensureServer } = require("./server-setup");
const { registerLevels, rankEmbed, leaderboard, leaderboardEmbed, syncLeaderboard, levelInfo, getUser, rankPosition, LEVEL_ROLES } = require("./levels");
const { ROLES_FOOTER, rolesPanel, handleSelfRole } = require("./roles");
const { upsertPanel } = require("./panels");
const { handleTicketButton } = require("./tickets");
const { MODERATION_COMMANDS, handleModerationCommand, registerModeration } = require("./moderation");
const { registerRegisteredSync, syncRegisteredMembers } = require("./registered");
const { INFO_COMMANDS, handleInfoCommand, helpEmbed } = require("./info");
const BOT_VERSION = require("./package.json").version;

const TOKEN = process.env.DISCORD_BOT_TOKEN;
const ANNOUNCE_CHANNEL_ID = process.env.VERIFY_CHANNEL_ID || "1582600251573805327";
const VERIFY_URL = process.env.VERIFY_URL || "https://craftcode-website.pages.dev/verify/start";
const WEBSITE_URL = process.env.WEBSITE_URL || "https://craftcode-website.pages.dev/";
const FOOTER = "CraftCode · Verificación";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

const commands = [
  {
    name: "rank",
    description: "Muestra tu nivel y tu XP en el servidor.",
    options: [{ type: ApplicationCommandOptionType.User, name: "usuario", description: "Miembro a consultar", required: false }],
  },
  { name: "leaderboard", description: "Muestra el ranking de niveles del servidor." },
  {
    name: "top",
    description: "Muestra el ranking de niveles del servidor (1 a 25 puestos).",
    options: [{ type: ApplicationCommandOptionType.Integer, name: "cantidad", description: "Cantidad de puestos (1-25)", required: false, min_value: 1, max_value: 25 }],
  },
  {
    name: "perfil",
    description: "Muestra tu nivel, XP, puesto y antigüedad (o los de otro miembro).",
    options: [{ type: ApplicationCommandOptionType.User, name: "usuario", description: "Miembro a consultar", required: false }],
  },
  {
    name: "nivel",
    description: "Muestra tu nivel y tu XP en el servidor.",
    options: [{ type: ApplicationCommandOptionType.User, name: "usuario", description: "Miembro a consultar", required: false }],
  },
  { name: "recompensas", description: "Muestra los roles y recompensas por nivel." },
  {
    name: "sugerencia",
    description: "Envía una sugerencia al equipo de CraftCode.",
    options: [{ type: ApplicationCommandOptionType.String, name: "texto", description: "Tu sugerencia para mejorar CraftCode", required: true, max_length: 800 }],
  },
  { name: "web", description: "Enlaces oficiales de CraftCode: web, panel, descarga y Discord." },
  { name: "roles", description: "Abre el menú para elegir tus roles de intereses." },
  { name: "verificar", description: "Recibe el enlace para verificarte en el servidor." },
  {
    name: "setup",
    description: "Crea o actualiza los canales, roles y paneles del servidor.",
    default_member_permissions: String(PermissionFlagsBits.ManageGuild),
  },
  ...MODERATION_COMMANDS,
  ...INFO_COMMANDS,
];

function brandUrl() {
  try {
    return new URL("/brand.svg", WEBSITE_URL).toString();
  } catch {
    return undefined;
  }
}

function buildAnnouncement() {
  const embed = new EmbedBuilder()
    .setTitle("Verificación de cuenta")
    .setDescription(
      "Haz clic en el botón para verificar tu cuenta y acceder a todos los canales del servidor.\nEl proceso tarda unos segundos y se completa desde la web.",
    )
    .setColor(0xf4a15b)
    .addFields(
      { name: "1 · Verifica", value: "Pulsa el botón **Verificarme** de abajo." },
      { name: "2 · Inicia sesión", value: "Conecta tu cuenta de Discord en la página de verificación." },
      { name: "3 · Listo", value: "Recibirás el rol de verificado y acceso al servidor." },
    )
    .setFooter({ text: FOOTER })
    .setTimestamp();

  const logo = brandUrl();
  if (logo) embed.setThumbnail(logo);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel("Verificarme").setStyle(ButtonStyle.Link).setURL(VERIFY_URL),
    new ButtonBuilder().setLabel("Web de CraftCode").setStyle(ButtonStyle.Link).setURL(WEBSITE_URL),
  );

  return { embeds: [embed], components: [row] };
}

async function postAnnouncement() {
  if (!client.isReady()) return;
  const channel = await client.channels.fetch(ANNOUNCE_CHANNEL_ID).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    console.error(`Channel ${ANNOUNCE_CHANNEL_ID} not found or not text-based`);
    return;
  }
  try {
    await upsertPanel(channel, FOOTER, buildAnnouncement());
    console.log("Announcement posted or updated");
  } catch (error) {
    console.error("Failed to post announcement", error);
  }
}

async function resolveTargetMember(interaction) {
  const direct = interaction.options.getMember("usuario");
  if (direct) return direct;
  const user = interaction.options.getUser("usuario");
  if (user) return interaction.guild.members.fetch(user.id).catch(() => null);
  return interaction.member;
}

function rewardsEmbed() {
  const list = LEVEL_ROLES.map((role) => `Nivel **${role.level}** → ${role.name}`).join(" · ");
  return new EmbedBuilder()
    .setTitle("🎁 Recompensas por nivel")
    .setColor(0xf4a15b)
    .setDescription("Gana XP escribiendo en el servidor y participando en los canales de voz Boss.")
    .addFields(
      { name: "Cómo se gana XP", value: "15–25 XP por mensaje (cada 30 s). En canales Boss el XP se duplica y el tiempo en voz también da XP." },
      { name: "Roles automáticos", value: list || "Sin roles configurados." },
      { name: "Nivel máximo con rol", value: "Nivel 100 (premio especial). Los niveles siguen subiendo después." },
    )
    .setFooter({ text: "CraftCode · Niveles" })
    .setTimestamp();
}

async function handlePrivateCommand(interaction) {
  const name = interaction.commandName;
  const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID || "") ?? client.guilds.cache.first();

  if (name === "rank" || name === "nivel" || name === "perfil") {
    if (!guild) {
      await interaction.reply({ content: "Todavía no estoy en el servidor de CraftCode.", flags: MessageFlags.Ephemeral });
      return;
    }
    const user = interaction.user;
    const member = { id: user.id, displayName: user.globalName || user.username, user };
    const embed = rankEmbed(member, guild);
    embed.setDescription("Vista privada de tu progreso en el servidor de CraftCode.");
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (name === "leaderboard" || name === "top") {
    if (!guild) {
      await interaction.reply({ content: "Todavía no estoy en el servidor de CraftCode.", flags: MessageFlags.Ephemeral });
      return;
    }
    const amount = name === "top" ? (interaction.options.getInteger("cantidad") ?? 10) : 10;
    await interaction.reply({ embeds: [leaderboardEmbed(guild, leaderboard(guild.id, amount))], flags: MessageFlags.Ephemeral });
    return;
  }

  if (name === "recompensas") {
    await interaction.reply({ embeds: [rewardsEmbed()], flags: MessageFlags.Ephemeral });
    return;
  }

  if (name === "help") {
    await interaction.reply({ embeds: [helpEmbed()], flags: MessageFlags.Ephemeral });
    return;
  }

  if (name === "ping") {
    await interaction.reply({ content: `🏓 Pong · WebSocket: **${interaction.client.ws.ping} ms**`, flags: MessageFlags.Ephemeral });
    return;
  }

  if (name === "verificar" || name === "web") {
    await interaction.reply({
      content: `**CraftCode**\nWeb: ${WEBSITE_URL}\nPanel de sesiones: ${WEBSITE_URL.replace(/\/$/, "")}/dashboard\nDescargar: ${WEBSITE_URL.replace(/\/$/, "")}/descargar\nVerificarte: ${VERIFY_URL}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.reply({
    content: "Ese comando solo funciona dentro del servidor. En privado puedes usar /rank, /perfil, /nivel, /leaderboard, /top, /recompensas, /help, /ping, /verificar y /web.",
    flags: MessageFlags.Ephemeral,
  });
}

async function handleCommand(interaction) {
  if (!interaction.guild) {
    await handlePrivateCommand(interaction);
    return;
  }

  if (await handleModerationCommand(interaction)) return;
  if (await handleInfoCommand(interaction)) return;

  if (interaction.commandName === "rank" || interaction.commandName === "perfil" || interaction.commandName === "nivel") {
    const member = await resolveTargetMember(interaction);
    if (!member) {
      await interaction.reply({ content: "No encontré a ese miembro.", flags: MessageFlags.Ephemeral });
      return;
    }
    const embed = rankEmbed(member, interaction.guild);
    if (interaction.commandName === "perfil") {
      embed.addFields(
        { name: "Miembro desde", value: member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : "—", inline: true },
        { name: "Cuenta creada", value: member.user?.createdTimestamp ? `<t:${Math.floor(member.user.createdTimestamp / 1000)}:D>` : "—", inline: true },
      );
    }
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (interaction.commandName === "leaderboard" || interaction.commandName === "top") {
    const amount = interaction.commandName === "top" ? (interaction.options.getInteger("cantidad") ?? 10) : 10;
    await interaction.reply({ embeds: [leaderboardEmbed(interaction.guild, leaderboard(interaction.guild.id, amount))] });
    return;
  }

  if (interaction.commandName === "recompensas") {
    await interaction.reply({ embeds: [rewardsEmbed()] });
    return;
  }

  if (interaction.commandName === "sugerencia") {
    const text = interaction.options.getString("texto", true).trim();
    if (text.length < 5) {
      await interaction.reply({ content: "Escribe una sugerencia un poco más larga.", flags: MessageFlags.Ephemeral });
      return;
    }
    const channel = interaction.guild.channels.cache.find((item) => item.isTextBased?.() && /sugerencias/i.test(item.name));
    if (!channel) {
      await interaction.reply({ content: "No encontré el canal de sugerencias en este servidor.", flags: MessageFlags.Ephemeral });
      return;
    }
    const embed = new EmbedBuilder()
      .setTitle("💡 Nueva sugerencia")
      .setDescription(text.slice(0, 800))
      .setColor(0x62e3d0)
      .addFields({ name: "Enviada por", value: `<@${interaction.user.id}> · ${interaction.user.username}`, inline: true })
      .setFooter({ text: "CraftCode · Sugerencias" })
      .setTimestamp();
    await channel.send({ embeds: [embed] });
    await interaction.reply({ content: "¡Gracias! Tu sugerencia se envió al equipo de CraftCode.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === "web") {
    const base = WEBSITE_URL.replace(/\/$/, "");
    const embed = new EmbedBuilder()
      .setTitle("🌐 CraftCode")
      .setColor(0xff9d5c)
      .setDescription(`[Web oficial](${base}/) · [Panel de sesiones](${base}/dashboard) · [Descargar](${base}/descargar) · [Promoción](${base}/promocion)`)
      .setFooter({ text: FOOTER });
    // En guild se responde en publico con enlace a la web; en privado ya se responde con texto.
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (interaction.commandName === "roles") {
    await interaction.reply({ ...rolesPanel(), flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.commandName === "verificar") {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setLabel("Verificarme").setStyle(ButtonStyle.Link).setURL(VERIFY_URL),
    );
    await interaction.reply({
      content: "Pulsa el botón para iniciar sesión con Discord y recibir el rol de verificado.",
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.commandName === "setup") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: "Necesitas el permiso **Administrar servidor**.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const changes = await ensureServer(interaction.guild);
    await interaction.editReply({ content: `Servidor actualizado ✅\n${changes.map((line) => `• ${line}`).join("\n")}` });
  }
}

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      await handleCommand(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId === "selfroles") {
      await handleSelfRole(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith("ticket:")) {
      await handleTicketButton(interaction);
    }
  } catch (error) {
    console.error("Interaction error", error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "No se pudo completar la acción.", flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

// Congratulate each member who joins the server in WELCOME_CHANNEL_ID.
registerWelcome(client);
registerLevels(client);
registerModeration(client);
registerRegisteredSync(client);

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag} · CraftBot v${BOT_VERSION}`);
  await c.application.commands.set(commands).catch((error) => console.error("Failed to register commands", error));
  for (const guild of c.guilds.cache.values()) {
    try {
      const changes = await ensureServer(guild);
      console.log(`Server setup (${guild.name}): ${changes.join(", ")}`);
      await syncLeaderboard(guild);
    } catch (error) {
      console.error(`Server setup failed for ${guild.name}`, error);
    }
  }
  await syncRegisteredMembers(client);
  await postAnnouncement();
});

client.on(Events.Error, (err) => console.error("Client error", err));
process.on("unhandledRejection", (error) => console.error("Unhandled rejection", error));
process.on("uncaughtException", (error) => console.error("Uncaught exception", error));

if (TOKEN)
  client.login(TOKEN).catch((error) => {
    console.error("Login failed. Enable Server Members Intent in the Discord Developer Portal.", error);
  });
else console.error("Missing DISCORD_BOT_TOKEN");

module.exports = { buildAnnouncement, commands, ROLES_FOOTER, BOT_VERSION };
