const fs = require("node:fs");
const path = require("node:path");
const { Events, EmbedBuilder } = require("discord.js");
const { upsertPanel } = require("./panels");

const DATA_FILE = path.join(__dirname, "data", "levels.json");
const XP_COOLDOWN_MS = 30_000;
const XP_MIN = 15;
const XP_MAX = 25;
const BOSS_XP = 25;
// Being in a voice channel gives XP every minute: x2 in any voice channel, x3 in a Boss channel.
const VOICE_XP_MULTIPLIER = 2;
const BOSS_VOICE_MULTIPLIER = 3;
const VOICE_XP = (XP_MIN + XP_MAX) * VOICE_XP_MULTIPLIER;
const BOSS_VOICE_XP = (XP_MIN + XP_MAX) * BOSS_VOICE_MULTIPLIER;
const VOICE_TICK_MS = 60_000;
const BOSS_COOLDOWN_MS = 55_000;
const BOSS_MESSAGE_MULTIPLIER = 2;
const MAX_ROLE_LEVEL = 100;
const ACCENT = 0xf4a15b;
const RANKING_FOOTER = "CraftCode · Niveles";
const API_URL = (process.env.CRAFTCODE_API_URL || "https://craftcode-account-api-production.bddjf00.workers.dev").replace(/\/$/, "");
const BOT_TOKEN = process.env.BOT_LEVELS_TOKEN || "";

const ROLE_COLORS = [0x62e3d0, 0x5cc8ff, 0x7aa2ff, 0x9b8cff, 0xa78bfa, 0xc084fc, 0xe879f9, 0xf472b6, 0xfb7185, 0xff6b6b];
// Reward roles are granted every 5 levels: Nivel 5, Nivel 10 ... Nivel 100. Levels stay infinite above 100.
const LEVEL_ROLES = [];
for (let level = 5; level <= MAX_ROLE_LEVEL; level += 5) {
  LEVEL_ROLES.push({
    level,
    name: `Nivel ${level}`,
    color: level === MAX_ROLE_LEVEL ? 0xffd700 : ROLE_COLORS[(level / 5 - 1) % ROLE_COLORS.length],
  });
}

let clientRef = null;
let rankingTimer = null;
let pushTimer = null;
const pendingRankingGuilds = new Set();
const pendingPushGuilds = new Set();

const store = load();

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function persist() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, DATA_FILE);
}

// Each level needs a little more XP than the last: 100, 155, 220, 295... Levels never stop.
function xpForLevel(level) {
  return 5 * level * level + 50 * level + 100;
}

function levelInfo(xp) {
  let level = 0;
  let spent = 0;
  while (xp >= spent + xpForLevel(level)) {
    spent += xpForLevel(level);
    level += 1;
  }
  return { level, into: xp - spent, need: xpForLevel(level), spent };
}

function safeNumber(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function guildUsers(guildId) {
  store[guildId] ??= { users: {} };
  if (!store[guildId].users || typeof store[guildId].users !== "object") store[guildId].users = {};
  return store[guildId].users;
}

function getUser(guildId, userId) {
  const users = guildUsers(guildId);
  const current = users[userId];
  if (!current || typeof current !== "object") {
    users[userId] = { xp: 0, messages: 0, lastXpAt: 0, lastBossAt: 0, name: "" };
  } else {
    current.xp = safeNumber(current.xp);
    current.messages = safeNumber(current.messages);
    current.lastXpAt = safeNumber(current.lastXpAt);
    current.lastBossAt = safeNumber(current.lastBossAt);
  }
  return users[userId];
}

function rankPosition(guildId, userId) {
  const users = Object.entries(guildUsers(guildId));
  users.sort((a, b) => safeNumber(b[1]?.xp) - safeNumber(a[1]?.xp));
  return users.findIndex(([id]) => id === userId) + 1;
}

function leaderboard(guildId, limit = 10) {
  return Object.entries(guildUsers(guildId))
    .map(([id, data]) => ({
      id,
      name: typeof data?.name === "string" ? data.name : "",
      xp: safeNumber(data?.xp),
      messages: safeNumber(data?.messages),
      level: levelInfo(safeNumber(data?.xp)).level,
    }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, limit);
}

function progressBar(into, need, size = 12) {
  const filled = Math.max(0, Math.min(size, Math.round((into / need) * size)));
  return "█".repeat(filled) + "░".repeat(size - filled);
}

function isBossChannel(channel) {
  return Boolean(channel && typeof channel.name === "string" && /boss/i.test(channel.name));
}

function nextReward(info) {
  const next = LEVEL_ROLES.find((role) => role.level > info.level);
  if (next) return `Próximo rol: **${next.name}** en el nivel ${next.level}`;
  if (info.level >= MAX_ROLE_LEVEL) return "Nivel máximo de rol alcanzado. Sigue subiendo: los niveles son infinitos 🏆";
  return "Sigue escribiendo para desbloquear el siguiente rol";
}

function rankEmbed(member, guild) {
  const data = getUser(guild.id, member.id);
  const info = levelInfo(data.xp);
  const position = rankPosition(guild.id, member.id);
  const embed = new EmbedBuilder()
    .setTitle(`Nivel de ${member.displayName}`)
    .setColor(ACCENT)
    .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
    .addFields(
      { name: "Nivel", value: `**${info.level}**`, inline: true },
      { name: "Puesto en el servidor", value: `**#${position}**`, inline: true },
      { name: "Mensajes", value: `**${data.messages}**`, inline: true },
      { name: "Progreso", value: `${progressBar(info.into, info.need)}  ${info.into} / ${info.need} XP` },
      { name: "Recompensa", value: nextReward(info) },
    )
    .setFooter({ text: "CraftCode · Niveles" })
    .setTimestamp();
  return embed;
}

function leaderboardEmbed(guild, rows) {
  const lines = rows.map((row, index) => {
    const info = levelInfo(row.xp);
    const medal = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : `**${index + 1}.**`;
    return `${medal} <@${row.id}> · Nivel **${info.level}** · ${row.xp} XP`;
  });
  return new EmbedBuilder()
    .setTitle("🏆 Ranking de CraftCode")
    .setDescription(lines.length ? lines.join("\n") : "Todavía no hay actividad. Escribe un mensaje para empezar.")
    .setColor(ACCENT)
    .setFooter({ text: RANKING_FOOTER })
    .setTimestamp();
}

function levelUpEmbed(member, level) {
  const reward = LEVEL_ROLES.find((role) => role.level === level);
  const embed = new EmbedBuilder()
    .setTitle("¡Subiste de nivel! 🎉")
    .setDescription(`<@${member.id}> llegó al **nivel ${level}**.`)
    .setColor(reward?.color ?? ACCENT)
    .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
    .setFooter({ text: "CraftCode · Niveles" })
    .setTimestamp();
  if (reward) embed.addFields({ name: "Nuevo rol", value: `Se te otorgó **${reward.name}**.` });
  if (level === MAX_ROLE_LEVEL) {
    embed.addFields({ name: "Premio especial", value: "¡Alcanzaste el nivel 100! Contacta con el equipo para recibir tu premio." });
  }
  return embed;
}

async function syncLevelRoles(member, level) {
  const reached = LEVEL_ROLES.filter((role) => level >= role.level);
  const highest = reached[reached.length - 1];
  const wanted = highest ? [highest.name] : [];
  const managed = new Set(LEVEL_ROLES.map((role) => role.name));

  for (const role of member.roles.cache.values()) {
    if (managed.has(role.name) && !wanted.includes(role.name)) {
      await member.roles.remove(role, "Recompensa de nivel").catch(() => {});
    }
  }
  for (const name of wanted) {
    const role = member.guild.roles.cache.find((item) => item.name === name && !item.managed);
    if (role && !member.roles.cache.has(role.id)) {
      await member.roles.add(role, "Recompensa de nivel").catch(() => {});
    }
  }
}

function scheduleRankingUpdate(guild) {
  if (!guild) return;
  pendingRankingGuilds.add(guild);
  if (rankingTimer) return;
  rankingTimer = setTimeout(() => {
    rankingTimer = null;
    const guilds = [...pendingRankingGuilds];
    pendingRankingGuilds.clear();
    for (const item of guilds) void refreshRankingPanel(item);
  }, 3_000);
}

async function refreshRankingPanel(guild) {
  const channel = guild.channels.cache.find((item) => item.isTextBased?.() && /^ranking$/i.test(item.name));
  if (!channel) return;
  try {
    await upsertPanel(channel, RANKING_FOOTER, { embeds: [leaderboardEmbed(guild, leaderboard(guild.id, 10))] });
  } catch (error) {
    console.error("No se pudo actualizar el panel de ranking", error?.message ?? error);
  }
}

function scheduleLeaderboardPush(guild) {
  if (!guild || !BOT_TOKEN) return;
  pendingPushGuilds.add(guild);
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    const guilds = [...pendingPushGuilds];
    pendingPushGuilds.clear();
    for (const item of guilds) void pushLeaderboard(item);
  }, 4_000);
}

async function pushLeaderboard(guild) {
  if (!guild || !BOT_TOKEN || typeof fetch !== "function") return;
  const rows = leaderboard(guild.id, 500);
  if (rows.length === 0) return;
  const users = [];
  // Solo se consulta a Discord por los primeros miembros sin nombre guardado; el resto usa caché o "Miembro".
  let pendingFetches = 25;
  for (const row of rows) {
    let name = row.name || "";
    if (!name) {
      const cached = guild.members.cache.get(row.id);
      if (cached) {
        name = cached.displayName ?? cached.user?.username ?? "";
      } else if (pendingFetches > 0) {
        pendingFetches -= 1;
        try {
          const member = await guild.members.fetch(row.id).catch(() => null);
          name = member?.displayName ?? member?.user?.username ?? "";
        } catch {}
      }
      if (name) {
        const stored = guildUsers(guild.id)[row.id];
        if (stored) {
          stored.name = name.slice(0, 80);
          persist();
        }
      }
    }
    users.push({ id: row.id, name: (name || "Miembro").slice(0, 80), xp: row.xp, level: row.level, messages: row.messages });
  }
  try {
    const response = await fetch(`${API_URL}/bot/levels`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${BOT_TOKEN}` },
      body: JSON.stringify({ guild_id: guild.id, users }),
    });
    if (!response.ok) console.error(`Leaderboard push failed: HTTP ${response.status}`);
  } catch (error) {
    console.error("Leaderboard push failed", error?.message ?? error);
  }
}

// Awards server-side XP. XP only changes through this function, so members cannot set their own level.
function addXp(guild, member, amount, { channel = null, boss = false } = {}) {
  if (!guild || !member || member.user?.bot) return null;
  const gain = Math.max(0, Math.min(200, Math.floor(amount)));
  if (gain === 0) return null;
  const user = getUser(guild.id, member.id);
  if (typeof member.displayName === "string" && member.displayName.length > 0) user.name = member.displayName.slice(0, 80);
  const before = levelInfo(user.xp).level;
  user.xp += gain;
  const after = levelInfo(user.xp).level;
  persist();
  return { before, after, xp: user.xp, channel, boss };
}

function announceLevelUp(member, result) {
  if (!result || result.after <= result.before) return;
  void (async () => {
    await syncLevelRoles(member, result.after);
    if (result.channel?.send) {
      const content = `<@${member.id}>`;
      const payload = { embeds: [levelUpEmbed(member, result.after)] };
      if (result.after - result.before > 1) {
        payload.embeds[0].setDescription(`<@${member.id}> llegó al **nivel ${result.after}**.`);
      }
      await result.channel.send({ content, embeds: payload.embeds }).catch(() => {});
    }
    scheduleRankingUpdate(member.guild);
    scheduleLeaderboardPush(member.guild);
  })();
}

function registerLevels(client) {
  clientRef = client;

  client.on(Events.MessageCreate, (message) => {
    if (!message.guild || message.author?.bot || message.system) return;

    const inBossVoice = isBossChannel(message.member?.voice?.channel);
    const inBossText = isBossChannel(message.channel);
    const boss = inBossVoice || inBossText;

    const user = getUser(message.guild.id, message.author.id);
    const now = Date.now();
    if (now - (user.lastXpAt ?? 0) < XP_COOLDOWN_MS) return;

    user.lastXpAt = now;
    user.messages += 1;
    const base = XP_MIN + Math.floor(Math.random() * (XP_MAX - XP_MIN + 1));
    const result = addXp(message.guild, message.member, boss ? Math.floor(base * BOSS_MESSAGE_MULTIPLIER) : base, {
      channel: message.channel,
      boss,
    });
    if (!result || !message.member) return;
    announceLevelUp(message.member, result);
    // El panel y la API /leaderboard se actualizan aunque no haya subida de nivel.
    scheduleRankingUpdate(message.guild);
    scheduleLeaderboardPush(message.guild);
  });

  // Voice XP for every voice channel: joining awards XP once per cooldown, staying awards XP each minute.
  // Any voice channel multiplies the normal XP by 2; Boss channels multiply it by 3.
  function grantVoiceXp(member, channel) {
    if (!member || member.user?.bot || !channel || !channel.isVoiceBased?.()) return;
    const boss = isBossChannel(channel);
    const user = getUser(member.guild.id, member.id);
    const now = Date.now();
    if (now - user.lastBossAt < BOSS_COOLDOWN_MS) return;
    user.lastBossAt = now;
    const amount = boss ? BOSS_VOICE_XP : VOICE_XP;
    const result = addXp(member.guild, member, amount, {
      channel: member.guild.channels.cache.find((item) => item.isTextBased?.() && /^general$/i.test(item.name)) ?? null,
      boss,
    });
    announceLevelUp(member, result);
    scheduleRankingUpdate(member.guild);
    scheduleLeaderboardPush(member.guild);
  }

  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    if (!newState.member || newState.channelId === oldState.channelId) return;
    grantVoiceXp(newState.member, newState.channel);
  });

  const timer = setInterval(() => {
    if (!clientRef?.isReady()) return;
    for (const guild of clientRef.guilds.cache.values()) {
      for (const channel of guild.channels.cache.values()) {
        if (!channel.isVoiceBased?.() || channel.id === guild.afkChannelId) continue;
        for (const member of channel.members.values()) grantVoiceXp(member, channel);
      }
    }
  }, VOICE_TICK_MS);
  timer.unref?.();

  // Sincroniza el panel y la API cada 5 minutos (nombres y XP al día).
  const syncTimer = setInterval(() => {
    if (!clientRef?.isReady()) return;
    for (const guild of clientRef.guilds.cache.values()) void syncLeaderboard(guild);
  }, 5 * 60_000);
  syncTimer.unref?.();
}

async function syncLeaderboard(guild) {
  await refreshRankingPanel(guild);
  await pushLeaderboard(guild);
}

module.exports = {
  LEVEL_ROLES,
  XP_COOLDOWN_MS,
  MAX_ROLE_LEVEL,
  xpForLevel,
  levelInfo,
  getUser,
  rankPosition,
  leaderboard,
  rankEmbed,
  leaderboardEmbed,
  registerLevels,
  refreshRankingPanel,
  pushLeaderboard,
  syncLeaderboard,
  isBossChannel,
};
