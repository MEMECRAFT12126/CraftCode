const fs = require("node:fs");
const path = require("node:path");
const {
  ApplicationCommandOptionType: OptionType,
  ChannelType,
  EmbedBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits: P,
} = require("discord.js");

const ACCENT = 0xf4a15b;
const MOD_FOOTER = "CraftCode · Moderación";
const MEMBER_FOOTER = "CraftCode · Registro de miembros";
const DATA_FILE = path.join(__dirname, "data", "warnings.json");
const SPAM_WINDOW_MS = 5_000;
const SPAM_LIMIT = 6;
const SPAM_TIMEOUT_MS = 60_000;
const TIMEOUT_CHOICES = [
  { name: "5 minutos", value: "5m" },
  { name: "10 minutos", value: "10m" },
  { name: "1 hora", value: "1h" },
  { name: "1 día", value: "1d" },
  { name: "7 días", value: "7d" },
];
const TIMEOUT_MS = { "5m": 5 * 60_000, "10m": 10 * 60_000, "1h": 60 * 60_000, "1d": 24 * 60 * 60_000, "7d": 7 * 24 * 60 * 60_000 };
const STAFF_PERMS = String(P.ManageMessages);

const MODERATION_COMMANDS = [
  {
    name: "warn",
    description: "Añade una advertencia a un miembro.",
    default_member_permissions: STAFF_PERMS,
    options: [
      { type: OptionType.User, name: "usuario", description: "Miembro a advertir", required: true },
      { type: OptionType.String, name: "motivo", description: "Motivo de la advertencia", required: true, max_length: 400 },
    ],
  },
  {
    name: "warnings",
    description: "Muestra las advertencias de un miembro.",
    default_member_permissions: STAFF_PERMS,
    options: [{ type: OptionType.User, name: "usuario", description: "Miembro a consultar", required: true }],
  },
  {
    name: "clear-warnings",
    description: "Borra todas las advertencias de un miembro.",
    default_member_permissions: STAFF_PERMS,
    options: [{ type: OptionType.User, name: "usuario", description: "Miembro a limpiar", required: true }],
  },
  {
    name: "timeout",
    description: "Silencia temporalmente a un miembro.",
    default_member_permissions: STAFF_PERMS,
    options: [
      { type: OptionType.User, name: "usuario", description: "Miembro a silenciar", required: true },
      { type: OptionType.String, name: "duracion", description: "Cuánto dura el silencio", required: true, choices: TIMEOUT_CHOICES },
      { type: OptionType.String, name: "motivo", description: "Motivo del silencio", required: false, max_length: 400 },
    ],
  },
  {
    name: "kick",
    description: "Expulsa a un miembro del servidor.",
    default_member_permissions: STAFF_PERMS,
    options: [
      { type: OptionType.User, name: "usuario", description: "Miembro a expulsar", required: true },
      { type: OptionType.String, name: "motivo", description: "Motivo de la expulsión", required: false, max_length: 400 },
    ],
  },
  {
    name: "ban",
    description: "Bloquea a un miembro y lo expulsa del servidor.",
    default_member_permissions: STAFF_PERMS,
    options: [
      { type: OptionType.User, name: "usuario", description: "Miembro a bloquear", required: true },
      { type: OptionType.String, name: "motivo", description: "Motivo del bloqueo", required: false, max_length: 400 },
      { type: OptionType.Integer, name: "dias", description: "Días de mensajes a borrar (0 a 7)", required: false, min_value: 0, max_value: 7 },
    ],
  },
  {
    name: "clear",
    description: "Borra hasta 100 mensajes del canal.",
    default_member_permissions: STAFF_PERMS,
    options: [
      { type: OptionType.Integer, name: "cantidad", description: "Cuántos mensajes borrar (1 a 100)", required: true, min_value: 1, max_value: 100 },
      { type: OptionType.User, name: "usuario", description: "Borra solo los mensajes de este miembro", required: false },
    ],
  },
];

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const store = load();

function persist() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(store));
}

function guildWarnings(guildId) {
  store[guildId] ??= {};
  return store[guildId];
}

function getWarnings(guildId, userId) {
  return guildWarnings(guildId)[userId] ?? [];
}

function addWarning(guildId, userId, warning) {
  const guildStore = guildWarnings(guildId);
  guildStore[userId] ??= [];
  guildStore[userId].push(warning);
  persist();
  return guildStore[userId];
}

function clearWarnings(guildId, userId) {
  const guildStore = guildWarnings(guildId);
  const removed = (guildStore[userId] ?? []).length;
  delete guildStore[userId];
  persist();
  return removed;
}

function isStaff(member) {
  if (!member) return false;
  if (member.permissions?.has(P.ManageMessages)) return true;
  return member.roles?.cache?.some((role) => role.name === "Moderador" || role.name === "Administrador") ?? false;
}

async function deny(interaction, message) {
  const payload = { content: message, flags: MessageFlags.Ephemeral };
  if (interaction.deferred || interaction.replied) await interaction.editReply({ content: message });
  else await interaction.reply(payload);
}

async function ensureStaff(interaction) {
  if (isStaff(interaction.member) || interaction.memberPermissions?.has(P.ManageMessages)) return true;
  await deny(interaction, "Necesitas ser del staff para usar este comando.");
  return false;
}

async function resolveMember(interaction, name = "usuario") {
  const member = interaction.options.getMember(name);
  if (member) return member;
  const user = interaction.options.getUser(name);
  if (!user) return null;
  return interaction.guild.members.fetch(user.id).catch(() => null);
}

function canSanction(interaction, target) {
  const me = interaction.guild.members.me;
  if (!me) return { ok: false, reason: "No soy miembro de este servidor." };
  if (target.id === interaction.user.id) return { ok: false, reason: "No puedes aplicarte esta acción." };
  if (target.id === me.id) return { ok: false, reason: "No puedo aplicarme esta acción." };
  if (target.id === interaction.guild.ownerId) return { ok: false, reason: "No se puede sancionar al dueño del servidor." };
  const actorIsOwner = interaction.user.id === interaction.guild.ownerId;
  if (!actorIsOwner && !interaction.memberPermissions?.has(P.Administrator)) {
    if (interaction.member.roles.highest.position <= target.roles.highest.position) {
      return { ok: false, reason: "Ese miembro tiene un rol igual o superior al tuyo." };
    }
  }
  if (!me.permissions.has(P.Administrator) && target.roles.highest.position >= me.roles.highest.position) {
    return { ok: false, reason: "Ese miembro tiene un rol igual o superior al mío." };
  }
  return { ok: true };
}

function reasonOf(interaction) {
  const reason = interaction.options.getString("motivo");
  return reason && reason.trim() ? reason.trim() : "Sin motivo especificado";
}

function actionEmbed(title, target, reason, moderator, color = ACCENT) {
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor(color)
    .addFields(
      { name: "Miembro", value: `${target.user} · \`${target.user.username}\``, inline: true },
      { name: "Moderador", value: `${moderator}`, inline: true },
      { name: "Motivo", value: reason },
    )
    .setFooter({ text: MOD_FOOTER })
    .setTimestamp();
  const avatar = target.user.displayAvatarURL?.({ size: 128 });
  if (avatar) embed.setThumbnail(avatar);
  return embed;
}

async function notifyMember(target, title, description, color = ACCENT) {
  if (!target?.send) return;
  try {
    await target.send({
      embeds: [new EmbedBuilder().setTitle(title).setDescription(description).setColor(color).setFooter({ text: MOD_FOOTER }).setTimestamp()],
    });
  } catch {
    // El miembro tiene los mensajes privados cerrados.
  }
}

async function findTextChannel(guild, name) {
  const cached = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildText && channel.name === name);
  if (cached) return cached;
  const all = await guild.channels.fetch().catch(() => null);
  return all?.find((channel) => channel.type === ChannelType.GuildText && channel.name === name) ?? null;
}

async function logAction(guild, embed) {
  const channel = await findTextChannel(guild, "moderacion");
  if (!channel) return;
  await channel.send({ embeds: [embed] }).catch(() => {});
}

async function ban(interaction) {
  if (!(await ensureStaff(interaction))) return;
  const target = await resolveMember(interaction);
  if (!target) return deny(interaction, "No encontré a ese miembro en el servidor.");
  const check = canSanction(interaction, target);
  if (!check.ok) return deny(interaction, check.reason);
  const reason = reasonOf(interaction);
  const days = Math.min(Math.max(interaction.options.getInteger("dias") ?? 0, 0), 7);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await notifyMember(target, "Has sido bloqueado de CraftCode", `**Motivo:** ${reason}`, 0xe74c3c);
  try {
    await target.ban({ reason: `${reason} · ${interaction.user.username}`, deleteMessageSeconds: days * 86_400 });
  } catch (error) {
    console.error("No se pudo bloquear al miembro", error);
    await interaction.editReply({ content: "No se pudo bloquear al miembro. Revisa mis permisos y mi posición en los roles." });
    return;
  }
  const embed = actionEmbed("🔨 Miembro bloqueado", target, reason, interaction.user, 0xe74c3c);
  await interaction.editReply({ embeds: [embed] });
  await logAction(interaction.guild, embed);
}

async function kick(interaction) {
  if (!(await ensureStaff(interaction))) return;
  const target = await resolveMember(interaction);
  if (!target) return deny(interaction, "No encontré a ese miembro en el servidor.");
  const check = canSanction(interaction, target);
  if (!check.ok) return deny(interaction, check.reason);
  const reason = reasonOf(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await notifyMember(target, "Has sido expulsado de CraftCode", `**Motivo:** ${reason}\nPuedes volver a entrar con una invitación.`, 0xe67e22);
  try {
    await target.kick(`${reason} · ${interaction.user.username}`);
  } catch (error) {
    console.error("No se pudo expulsar al miembro", error);
    await interaction.editReply({ content: "No se pudo expulsar al miembro. Revisa mis permisos y mi posición en los roles." });
    return;
  }
  const embed = actionEmbed("👢 Miembro expulsado", target, reason, interaction.user, 0xe67e22);
  await interaction.editReply({ embeds: [embed] });
  await logAction(interaction.guild, embed);
}

async function timeout(interaction) {
  if (!(await ensureStaff(interaction))) return;
  const target = await resolveMember(interaction);
  if (!target) return deny(interaction, "No encontré a ese miembro en el servidor.");
  const check = canSanction(interaction, target);
  if (!check.ok) return deny(interaction, check.reason);
  const choice = interaction.options.getString("duracion");
  const duration = TIMEOUT_MS[choice];
  if (!duration) return deny(interaction, "Duración no válida.");
  const reason = reasonOf(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await notifyMember(target, "Has sido silenciado en CraftCode", `**Duración:** ${choice}\n**Motivo:** ${reason}`, 0xffd07a);
  try {
    await target.timeout(duration, `${reason} · ${interaction.user.username}`);
  } catch (error) {
    console.error("No se pudo silenciar al miembro", error);
    await interaction.editReply({ content: "No se pudo silenciar al miembro. Revisa mis permisos y mi posición en los roles." });
    return;
  }
  const embed = actionEmbed("🔇 Miembro silenciado", target, reason, interaction.user, 0xffd07a).addFields({ name: "Duración", value: choice, inline: true });
  await interaction.editReply({ embeds: [embed] });
  await logAction(interaction.guild, embed);
}

async function warn(interaction) {
  if (!(await ensureStaff(interaction))) return;
  const target = await resolveMember(interaction);
  if (!target) return deny(interaction, "No encontré a ese miembro en el servidor.");
  const reason = reasonOf(interaction);
  const list = addWarning(interaction.guild.id, target.id, {
    reason,
    moderatorId: interaction.user.id,
    moderatorTag: interaction.user.username,
    createdAt: Date.now(),
  });
  await notifyMember(
    target,
    "Nueva advertencia en CraftCode",
    `**Motivo:** ${reason}\n**Total de advertencias:** ${list.length}`,
    0xffd07a,
  );
  const embed = actionEmbed("⚠️ Advertencia", target, reason, interaction.user, 0xffd07a).addFields({ name: "Total", value: `${list.length}`, inline: true });
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  await logAction(interaction.guild, embed);
}

async function warningsList(interaction) {
  if (!(await ensureStaff(interaction))) return;
  const target = await resolveMember(interaction);
  if (!target) return deny(interaction, "No encontré a ese miembro en el servidor.");
  const list = getWarnings(interaction.guild.id, target.id);
  const embed = new EmbedBuilder()
    .setTitle(`Advertencias de ${target.user.username}`)
    .setColor(ACCENT)
    .setFooter({ text: MOD_FOOTER })
    .setTimestamp();
  if (list.length === 0) {
    embed.setDescription("Este miembro no tiene advertencias.");
  } else {
    const lines = list.slice(-10).map((warning, index) => {
      const when = Math.floor(warning.createdAt / 1000);
      return `**${index + 1}.** ${warning.reason} — <t:${when}:d> · por @${warning.moderatorTag}`;
    });
    embed.setDescription(lines.join("\n"));
    embed.addFields({ name: "Total", value: `${list.length}`, inline: true });
    if (list.length > 10) embed.addFields({ name: "Nota", value: "Se muestran las últimas 10.", inline: true });
  }
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function clearWarningsCommand(interaction) {
  if (!(await ensureStaff(interaction))) return;
  const target = await resolveMember(interaction);
  if (!target) return deny(interaction, "No encontré a ese miembro en el servidor.");
  const removed = clearWarnings(interaction.guild.id, target.id);
  await interaction.reply({ content: `🧹 Advertencias borradas de ${target.user}: **${removed}**.`, flags: MessageFlags.Ephemeral });
  await logAction(
    interaction.guild,
    new EmbedBuilder()
      .setTitle("🧹 Advertencias borradas")
      .setColor(ACCENT)
      .addFields(
        { name: "Miembro", value: `${target.user} · \`${target.user.username}\``, inline: true },
        { name: "Moderador", value: `${interaction.user}`, inline: true },
        { name: "Cantidad", value: `${removed}`, inline: true },
      )
      .setFooter({ text: MOD_FOOTER })
      .setTimestamp(),
  );
}

async function clear(interaction) {
  if (!(await ensureStaff(interaction))) return;
  const channel = interaction.channel;
  if (!channel || !channel.isTextBased?.() || typeof channel.bulkDelete !== "function") {
    return deny(interaction, "Este comando solo funciona en canales de texto.");
  }
  const amount = interaction.options.getInteger("cantidad", true);
  const user = interaction.options.getUser("usuario");
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let fetched;
  try {
    fetched = await channel.messages.fetch({ limit: 100 });
  } catch {
    await interaction.editReply({ content: "No se pudieron leer los mensajes del canal." });
    return;
  }
  const chosen = [...fetched.values()].filter((message) => !user || message.author.id === user.id).slice(0, amount);
  if (chosen.length === 0) {
    await interaction.editReply({ content: "No encontré mensajes para borrar." });
    return;
  }
  const limit = 14 * 24 * 60 * 60 * 1000;
  const recent = chosen.filter((message) => Date.now() - message.createdTimestamp < limit - 60_000);
  const old = chosen.filter((message) => !recent.includes(message));
  let deleted = 0;
  let failed = 0;
  if (recent.length === 1) {
    deleted += await recent[0].delete().then(() => 1).catch(() => 0);
  } else if (recent.length > 1) {
    const result = await channel.bulkDelete(recent, true).catch(() => null);
    deleted += result?.size ?? 0;
  }
  for (const message of old) {
    deleted += await message.delete().then(() => 1).catch(() => 0);
  }
  failed = chosen.length - deleted;
  await interaction.editReply({
    content: `🧹 Mensajes borrados: **${deleted}**${failed > 0 ? ` · no se pudieron borrar: ${failed}` : ""}`,
  });
  await logAction(
    interaction.guild,
    new EmbedBuilder()
      .setTitle("🧹 Mensajes borrados")
      .setColor(ACCENT)
      .addFields(
        { name: "Canal", value: `${channel}`, inline: true },
        { name: "Moderador", value: `${interaction.user}`, inline: true },
        { name: "Cantidad", value: `${deleted}`, inline: true },
        { name: "Filtro", value: user ? `${user}` : "Todos los autores" },
      )
      .setFooter({ text: MOD_FOOTER })
      .setTimestamp(),
  );
}

async function handleModerationCommand(interaction) {
  switch (interaction.commandName) {
    case "ban":
      await ban(interaction);
      return true;
    case "kick":
      await kick(interaction);
      return true;
    case "timeout":
      await timeout(interaction);
      return true;
    case "warn":
      await warn(interaction);
      return true;
    case "warnings":
      await warningsList(interaction);
      return true;
    case "clear-warnings":
      await clearWarningsCommand(interaction);
      return true;
    case "clear":
      await clear(interaction);
      return true;
    default:
      return false;
  }
}

async function handleMemberEvent(guild, member, joined) {
  const channel = await findTextChannel(guild, "registro-miembros");
  if (!channel) return;
  const embed = new EmbedBuilder()
    .setTitle(joined ? "📥 Miembro nuevo" : "📤 Miembro salió")
    .setColor(joined ? 0x2ecc71 : 0xe67e22)
    .setFooter({ text: MEMBER_FOOTER })
    .setTimestamp();
  const lines = [`${member.user} · \`${member.user.username}\` (${member.id})`];
  if (member.user.createdTimestamp) lines.push(`Cuenta creada: <t:${Math.floor(member.user.createdTimestamp / 1000)}:D>`);
  if (!joined && member.joinedTimestamp) lines.push(`Se unió: <t:${Math.floor(member.joinedTimestamp / 1000)}:D>`);
  embed.setDescription(lines.join("\n"));
  const avatar = member.user.displayAvatarURL?.({ size: 128 });
  if (avatar) embed.setThumbnail(avatar);
  await channel.send({ embeds: [embed] }).catch(() => {});
}

/** Auto-moderation (spam and mass mentions) plus join/leave logs. */
function registerModeration(client) {
  const spamTracker = new Map();

  client.on(Events.MessageCreate, (message) => {
    void (async () => {
      if (!message.guild || message.author?.bot || message.system || !message.member) return;
      if (isStaff(message.member)) return;

      if (message.mentions.users.size >= 5 || message.mentions.everyone) {
        await message.delete().catch(() => {});
        await logAction(
          message.guild,
          new EmbedBuilder()
            .setTitle("🚫 Auto-moderación · Mención masiva")
            .setColor(0xe74c3c)
            .addFields(
              { name: "Miembro", value: `${message.author} · \`${message.author.username}\``, inline: true },
              { name: "Canal", value: `${message.channel}`, inline: true },
              { name: "Acción", value: "Mensaje borrado" },
            )
            .setFooter({ text: MOD_FOOTER })
            .setTimestamp(),
        );
        await notifyMember(message.author, "Aviso de moderación", "No menciones a todos ni a muchos usuarios en un solo mensaje.");
        return;
      }

      const now = Date.now();
      const key = `${message.guild.id}:${message.author.id}`;
      const history = (spamTracker.get(key) ?? []).filter((time) => now - time < SPAM_WINDOW_MS);
      history.push(now);
      spamTracker.set(key, history);
      if (spamTracker.size > 5000) spamTracker.clear();
      if (history.length < SPAM_LIMIT) return;

      spamTracker.delete(key);
      await message.delete().catch(() => {});
      let timedOut = false;
      if (message.member.moderatable) {
        timedOut = await message.member
          .timeout(SPAM_TIMEOUT_MS, "Auto-moderación: spam")
          .then(() => true)
          .catch(() => false);
      }
      await logAction(
        message.guild,
        new EmbedBuilder()
          .setTitle("🚫 Auto-moderación · Spam")
          .setColor(0xe74c3c)
          .addFields(
            { name: "Miembro", value: `${message.author} · \`${message.author.username}\``, inline: true },
            { name: "Canal", value: `${message.channel}`, inline: true },
            { name: "Acción", value: timedOut ? "Mensaje borrado y silencio de 1 minuto" : "Mensaje borrado" },
          )
          .setFooter({ text: MOD_FOOTER })
          .setTimestamp(),
      );
      await notifyMember(message.author, "Aviso de moderación", "Se detectó spam. Escribe con calma y evita repetir mensajes.");
    })().catch((error) => console.error("Auto-moderation error", error));
  });

  client.on(Events.GuildMemberAdd, (member) => {
    void handleMemberEvent(member.guild, member, true).catch((error) => console.error("Join log error", error));
  });

  client.on(Events.GuildMemberRemove, (member) => {
    void handleMemberEvent(member.guild, member, false).catch((error) => console.error("Leave log error", error));
  });
}

module.exports = {
  MODERATION_COMMANDS,
  handleModerationCommand,
  registerModeration,
  getWarnings,
};
