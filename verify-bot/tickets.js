const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits: P,
} = require("discord.js");

const TICKETS_FOOTER = "CraftCode · Tickets";
const TICKET_LOG_FOOTER = "CraftCode · Registro de tickets";
const TICKET_CATEGORY = "🎫 SOPORTE";
const TICKET_TOPIC_PREFIX = "CraftCode ticket · ";
const ACCENT = 0xf4a15b;

function ticketPanel() {
  const embed = new EmbedBuilder()
    .setTitle("🎫 Soporte de CraftCode")
    .setDescription(
      [
        "¿Necesitas ayuda con CraftCode, tu cuenta o el servidor? Abre un ticket privado y habla con el equipo.",
        "",
        "**Cómo funciona**",
        "• Pulsa **Abrir ticket** y se crea un canal privado solo para ti y el staff.",
        "• Cuenta el problema con pasos y capturas.",
        "• Cuando termines, pulsa **Cerrar ticket** y confirma.",
        "",
        "Antes de abrir, revisa #faq y #ayuda: muchas dudas ya tienen respuesta.",
      ].join("\n"),
    )
    .setColor(ACCENT)
    .setFooter({ text: TICKETS_FOOTER })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket:open").setLabel("Abrir ticket").setStyle(ButtonStyle.Primary).setEmoji("🎫"),
  );

  return { embeds: [embed], components: [row] };
}

function isTicketChannel(channel) {
  if (!channel) return false;
  const topic = typeof channel.topic === "string" && channel.topic.startsWith(TICKET_TOPIC_PREFIX);
  const name = typeof channel.name === "string" && channel.name.startsWith("ticket-");
  return topic || name;
}

function ticketOwnerId(channel) {
  return typeof channel?.topic === "string" && channel.topic.startsWith(TICKET_TOPIC_PREFIX)
    ? channel.topic.slice(TICKET_TOPIC_PREFIX.length).split(" ")[0]
    : null;
}

function canManageTicket(interaction) {
  if (interaction.memberPermissions?.has(P.ManageChannels)) return true;
  return (
    interaction.member?.roles?.cache?.some((role) => role.name === "Moderador" || role.name === "Administrador") ?? false
  );
}

/**
 * Channel overwrites for a ticket. @everyone and Verificado are explicitly denied
 * ViewChannel so the category's public access is never inherited. Only the
 * creator, the staff role and the bot keep access.
 */
function ticketOverwrites(guild, ownerId, me = guild.members.me) {
  const verified = guild.roles.cache.find((role) => role.name === "Verificado" && !role.managed);
  const moderator = guild.roles.cache.find((role) => role.name === "Moderador" && !role.managed);
  const ownerAllow = [
    P.ViewChannel,
    P.SendMessages,
    P.ReadMessageHistory,
    P.AttachFiles,
    P.EmbedLinks,
    P.AddReactions,
  ];
  const staffAllow = [...ownerAllow, P.ManageMessages];

  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [P.ViewChannel, P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.CreatePrivateThreads],
    },
  ];
  if (verified) overwrites.push({ id: verified.id, deny: [P.ViewChannel, P.SendMessages] });
  if (moderator) overwrites.push({ id: moderator.id, allow: staffAllow });
  if (ownerId) overwrites.push({ id: ownerId, allow: ownerAllow });
  if (me) overwrites.push({ id: me.id, allow: [...staffAllow, P.ManageChannels] });

  return overwrites;
}

/** Re-applies the private ticket overwrites to an existing ticket channel. */
async function enforceTicketOverwrites(channel, guild) {
  if (!channel || !isTicketChannel(channel)) return false;
  const overwrites = ticketOverwrites(guild, ticketOwnerId(channel), guild.members.me);
  await channel.permissionOverwrites.set(overwrites, "Solo creador, staff y bot");
  return true;
}

async function logTicketClose(guild, channel, closedBy) {
  const logChannel =
    guild.channels.cache.find((item) => item.type === ChannelType.GuildText && item.name === "registro-tickets") ??
    guild.channels.cache.find((item) => item.type === ChannelType.GuildText && item.name === "moderacion");
  if (!logChannel) return;

  const ownerId = ticketOwnerId(channel);
  const embed = new EmbedBuilder()
    .setTitle("🔒 Ticket cerrado")
    .setColor(ACCENT)
    .addFields(
      { name: "Canal", value: channel.name, inline: true },
      { name: "Creado por", value: ownerId ? `<@${ownerId}>` : "Desconocido", inline: true },
      { name: "Cerrado por", value: `<@${closedBy.id ?? closedBy}>`, inline: true },
    )
    .setFooter({ text: TICKET_LOG_FOOTER })
    .setTimestamp();

  await logChannel.send({ embeds: [embed] }).catch(() => {});
}

async function openTicket(interaction) {
  if (!interaction.guild || !interaction.member) {
    await interaction.reply({ content: "Este botón solo funciona en el servidor.", flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const guild = interaction.guild;
  const member = interaction.member;

  const existing = guild.channels.cache.find(
    (channel) =>
      channel.type === ChannelType.GuildText &&
      isTicketChannel(channel) &&
      ticketOwnerId(channel) === member.id,
  );
  if (existing) {
    await interaction.editReply({ content: `Ya tienes un ticket abierto: <#${existing.id}>` });
    return;
  }

  let category = guild.channels.cache.find(
    (channel) => channel.type === ChannelType.GuildCategory && channel.name === TICKET_CATEGORY,
  );
  if (!category) {
    category = await guild.channels.create({
      name: TICKET_CATEGORY,
      type: ChannelType.GuildCategory,
      reason: "Configuración de CraftCode",
    });
    guild.channels.cache.set(category.id, category);
  }

  const moderator = guild.roles.cache.find((role) => role.name === "Moderador" && !role.managed);
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  const username =
    (member.user?.username ?? "usuario")
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 16) || "usuario";
  const overwrites = ticketOverwrites(guild, member.id, me);

  let channel;
  try {
    channel = await guild.channels.create({
      name: `ticket-${username}`,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: `${TICKET_TOPIC_PREFIX}${member.id}`,
      permissionOverwrites: overwrites,
      reason: "Ticket de soporte",
    });
    // Replace any inherited category overwrite so Verificado never keeps ViewChannel.
    await channel.permissionOverwrites.set(overwrites, "Solo creador, staff y bot");
  } catch (error) {
    console.error("No se pudo crear el ticket", error);
    if (channel) await channel.delete("Fallo al fijar los permisos del ticket").catch(() => {});
    await interaction.editReply({
      content: "No se pudo crear el ticket. Revisa que el bot tenga permiso para gestionar canales.",
    });
    return;
  }
  guild.channels.cache.set(channel.id, channel);

  const embed = new EmbedBuilder()
    .setTitle("🎫 Ticket de soporte")
    .setDescription(
      [
        `Hola <@${member.id}>, ya puedes escribir aquí. El equipo de CraftCode te responderá en este canal.`,
        "",
        "Cuenta el problema con detalle: qué intentabas hacer, qué pasó y capturas si las tienes.",
      ].join("\n"),
    )
    .setColor(ACCENT)
    .addFields(
      { name: "Creado por", value: `<@${member.id}>`, inline: true },
      { name: "Estado", value: "Abierto", inline: true },
    )
    .setFooter({ text: TICKETS_FOOTER })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket:close").setLabel("Cerrar ticket").setStyle(ButtonStyle.Danger).setEmoji("🔒"),
  );

  const ping = `<@${member.id}>${moderator ? ` · <@&${moderator.id}>` : ""}`;
  await channel.send({ content: ping, embeds: [embed], components: [row] }).catch(() => {});
  await interaction.editReply({ content: `Ticket creado: <#${channel.id}>` });
}

async function handleTicketButton(interaction) {
  if (!interaction.guild) {
    await interaction.reply({ content: "Este botón solo funciona en el servidor.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.customId === "ticket:open") {
    await openTicket(interaction);
    return;
  }

  if (interaction.customId === "ticket:close") {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket:close:yes").setLabel("Sí, cerrar y borrar").setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId("ticket:close:no").setLabel("Cancelar").setStyle(ButtonStyle.Secondary),
    );
    await interaction.reply({
      content: "¿Seguro que quieres cerrar este ticket? El canal se borrará para todos.",
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId === "ticket:close:no") {
    await interaction.update({ content: "El ticket sigue abierto.", components: [] });
    return;
  }

  if (interaction.customId === "ticket:close:yes") {
    const channel = interaction.channel;
    if (!channel || !isTicketChannel(channel)) {
      await interaction.reply({ content: "Este botón solo funciona dentro de un ticket.", flags: MessageFlags.Ephemeral });
      return;
    }
    const isOwner = ticketOwnerId(channel) === interaction.user.id;
    if (!isOwner && !canManageTicket(interaction)) {
      await interaction.reply({
        content: "Solo quien abrió el ticket o el staff puede cerrarlo.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.update({ content: "Ticket cerrado. Borrando el canal…", components: [] });
    await logTicketClose(interaction.guild, channel, interaction.user);
    await channel.delete("Ticket cerrado").catch((error) => console.error("No se pudo borrar el ticket", error));
  }
}

module.exports = {
  TICKETS_FOOTER,
  TICKET_CATEGORY,
  ticketPanel,
  ticketOverwrites,
  enforceTicketOverwrites,
  isTicketChannel,
  handleTicketButton,
};
