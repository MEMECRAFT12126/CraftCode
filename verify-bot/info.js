const {
  ApplicationCommandOptionType: OptionType,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits: P,
} = require("discord.js");
const { getUser, levelInfo } = require("./levels");
const { getWarnings } = require("./moderation");

const ACCENT = 0xf4a15b;
const INFO_FOOTER = "CraftCode · Información";

const INFO_COMMANDS = [
  { name: "serverinfo", description: "Muestra información del servidor." },
  {
    name: "userinfo",
    description: "Muestra información de un miembro.",
    options: [{ type: OptionType.User, name: "usuario", description: "Miembro a consultar", required: false }],
  },
  {
    name: "avatar",
    description: "Muestra el avatar de un miembro.",
    options: [{ type: OptionType.User, name: "usuario", description: "Miembro a consultar", required: false }],
  },
  { name: "ping", description: "Muestra la latencia del bot." },
  { name: "help", description: "Muestra la lista de comandos del bot." },
];

function unix(date) {
  return Math.floor(date / 1000);
}

async function resolveMember(interaction, name = "usuario") {
  const member = interaction.options.getMember(name);
  if (member) return member;
  const user = interaction.options.getUser(name);
  if (!user) return null;
  return interaction.guild.members.fetch(user.id).catch(() => null);
}

async function serverInfo(interaction) {
  const guild = interaction.guild;
  const owner = await guild.fetchOwner().catch(() => null);
  const channels = guild.channels.cache;
  const text = channels.filter((channel) => channel.type === ChannelType.GuildText).size;
  const voice = channels.filter(
    (channel) => channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice,
  ).size;
  const categories = channels.filter((channel) => channel.type === ChannelType.GuildCategory).size;
  const embed = new EmbedBuilder()
    .setTitle(`📊 ${guild.name}`)
    .setColor(ACCENT)
    .addFields(
      { name: "Dueño", value: owner ? `${owner.user}` : "Desconocido", inline: true },
      { name: "Miembros", value: `${guild.memberCount}`, inline: true },
      { name: "Roles", value: `${guild.roles.cache.size}`, inline: true },
      { name: "Canales", value: `${text} de texto · ${voice} de voz · ${categories} categorías` },
      { name: "Mejoras", value: `Nivel ${guild.premiumTier} · ${guild.premiumSubscriptionCount ?? 0} boosts`, inline: true },
      { name: "Creado", value: `<t:${unix(guild.createdTimestamp)}:D>`, inline: true },
    )
    .setFooter({ text: INFO_FOOTER })
    .setTimestamp();
  const icon = guild.iconURL({ size: 128 });
  if (icon) embed.setThumbnail(icon);
  await interaction.reply({ embeds: [embed] });
}

async function userInfo(interaction) {
  const target = (await resolveMember(interaction)) ?? interaction.member;
  if (!target) {
    await interaction.reply({ content: "No encontré a ese miembro.", flags: MessageFlags.Ephemeral });
    return;
  }
  const levelData = getUser(interaction.guild.id, target.id);
  const info = levelInfo(levelData.xp ?? 0);
  const warnings = getWarnings(interaction.guild.id, target.id).length;
  const roles = target.roles.cache
    .filter((role) => role.id !== interaction.guild.id)
    .sort((a, b) => b.position - a.position)
    .map((role) => `<@&${role.id}>`)
    .slice(0, 12)
    .join(", ");
  const embed = new EmbedBuilder()
    .setTitle(`👤 ${target.user.username}`)
    .setColor(ACCENT)
    .addFields(
      { name: "Cuenta creada", value: `<t:${unix(target.user.createdTimestamp)}:D>`, inline: true },
      {
        name: "Se unió",
        value: target.joinedTimestamp ? `<t:${unix(target.joinedTimestamp)}:D>` : "—",
        inline: true,
      },
      { name: "Nivel", value: `Nivel ${info.level} · ${levelData.xp ?? 0} XP`, inline: true },
      { name: "Advertencias", value: `${warnings}`, inline: true },
      { name: "Roles", value: roles || "Sin roles" },
    )
    .setFooter({ text: INFO_FOOTER })
    .setTimestamp();
  const avatar = target.user.displayAvatarURL({ size: 128 });
  if (avatar) embed.setThumbnail(avatar);
  await interaction.reply({ embeds: [embed] });
}

async function avatar(interaction) {
  const user = interaction.options.getUser("usuario") ?? interaction.user;
  const embed = new EmbedBuilder()
    .setTitle(`🖼️ Avatar de ${user.username}`)
    .setColor(ACCENT)
    .setImage(user.displayAvatarURL({ size: 512, extension: "png" }))
    .setFooter({ text: INFO_FOOTER })
    .setTimestamp();
  await interaction.reply({ embeds: [embed] });
}

async function ping(interaction) {
  const start = Date.now();
  await interaction.reply({ content: "Midiendo latencia…", flags: MessageFlags.Ephemeral });
  const roundtrip = Date.now() - start;
  await interaction.editReply({
    content: `🏓 Pong · WebSocket: **${interaction.client.ws.ping} ms** · respuesta: **${roundtrip} ms**`,
  });
}

function helpEmbed() {
  return new EmbedBuilder()
    .setTitle("🤖 Comandos de CraftCode")
    .setDescription(
      [
        "Gana de **15 a 25 XP** por mensaje cada **30 segundos**. Al subir de nivel recibes roles automáticos.",
        "El bot también borra spam y menciones masivas, y te da la bienvenida por mensaje privado al entrar.",
      ].join("\n"),
    )
    .setColor(ACCENT)
    .addFields(
      {
        name: "Niveles y roles",
        value: [
          "`/rank [usuario]` · tu nivel, XP y puesto",
          "`/perfil [usuario]` · nivel, puesto y antigüedad",
          "`/nivel [usuario]` · tu nivel actual",
          "`/leaderboard` · top 10 del servidor",
          "`/top [cantidad]` · ranking de 1 a 25 puestos",
          "`/recompensas` · roles y premios por nivel",
          "`/roles` · elige tus roles de intereses",
          "`/verificar` · enlace privado de verificación",
        ].join("\n"),
      },
      {
        name: "Comunidad",
        value: ["`/sugerencia texto` · envía una idea al equipo", "`/web` · enlaces oficiales de CraftCode"].join("\n"),
      },
      {
        name: "Por privado (MD)",
        value: "También funcionan `/rank`, `/perfil`, `/nivel`, `/leaderboard`, `/top`, `/recompensas`, `/help`, `/ping`, `/verificar` y `/web` en mensaje directo.",
      },
      {
        name: "Moderación (staff)",
        value: [
          "`/warn usuario motivo` · añade una advertencia",
          "`/warnings usuario` · consulta sus advertencias",
          "`/clear-warnings usuario` · borra sus advertencias",
          "`/timeout usuario duracion motivo` · silencia un tiempo",
          "`/kick usuario motivo` · expulsa del servidor",
          "`/ban usuario motivo dias` · bloquea y borra mensajes",
          "`/clear cantidad [usuario]` · borra mensajes del canal",
        ].join("\n"),
      },
      {
        name: "Información",
        value: [
          "`/serverinfo` · datos del servidor",
          "`/userinfo [usuario]` · datos, nivel y avisos de un miembro",
          "`/avatar [usuario]` · su foto de perfil",
          "`/ping` · latencia del bot",
          "`/help` · esta lista",
        ].join("\n"),
      },
      {
        name: "Tickets y administración",
        value: "Abre un ticket privado con el botón de <#0>.\n`/setup` · actualiza canales, roles y paneles (administradores).",
      },
    )
    .setFooter({ text: "CraftCode · Ayuda" })
    .setTimestamp();
}

async function help(interaction) {
  const embed = helpEmbed();
  // Replace the placeholder with the real ticket channel mention when it exists.
  const ticketChannel = interaction.guild.channels.cache.find((channel) => channel.name === "abrir-ticket");
  const field = embed.data.fields?.find((item) => item.name === "Tickets y administración");
  if (field) field.value = field.value.replace("<#0>", ticketChannel ? `<#${ticketChannel.id}>` : "#abrir-ticket");
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleInfoCommand(interaction) {
  switch (interaction.commandName) {
    case "serverinfo":
      await serverInfo(interaction);
      return true;
    case "userinfo":
      await userInfo(interaction);
      return true;
    case "avatar":
      await avatar(interaction);
      return true;
    case "ping":
      await ping(interaction);
      return true;
    case "help":
      await help(interaction);
      return true;
    default:
      return false;
  }
}

module.exports = { INFO_COMMANDS, handleInfoCommand, helpEmbed };
