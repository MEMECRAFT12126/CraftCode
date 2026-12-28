const { ChannelType, EmbedBuilder, PermissionFlagsBits: P } = require("discord.js");
const { LEVEL_ROLES } = require("./levels");
const { SELF_ROLES, ROLES_FOOTER, rolesPanel } = require("./roles");
const { upsertPanel } = require("./panels");
const {
  ticketPanel,
  TICKETS_FOOTER,
  TICKET_CATEGORY,
  isTicketChannel,
  enforceTicketOverwrites,
} = require("./tickets");

const RULES_FOOTER = "CraftCode · Reglas";
const ADMIN_REQUESTS_FOOTER = "CraftCode · Administración";
const COMMANDS_FOOTER = "CraftCode · Comandos";
const RANKING_FOOTER = "CraftCode · Sistema de niveles";
const FAQ_FOOTER = "CraftCode · Preguntas";
const ESTADO_FOOTER = "CraftCode · Estado";
const WEBSITE_URL = process.env.WEBSITE_URL || "https://craftcode-website.pages.dev/";

const TEXT_ALLOW = [
  P.ViewChannel,
  P.SendMessages,
  P.SendMessagesInThreads,
  P.CreatePublicThreads,
  P.CreatePrivateThreads,
  P.ReadMessageHistory,
  P.EmbedLinks,
  P.AttachFiles,
  P.AddReactions,
  P.UseExternalEmojis,
];

// Categories and channels the bot creates or renames in place. Existing channels are reused by
// name (or alias) so the setup is safe to run again and never duplicates channels.
const PLAN = [
  {
    name: "📢 INFORMACIÓN",
    aliases: ["INFORMACION"],
    access: "info",
    channels: [
      { name: "verificacion", aliases: ["verificación"], topic: "Verifica tu cuenta para acceder al servidor.", readonly: true },
      { name: "bienvenida", aliases: ["welcome"], topic: "Aquí celebramos a cada nuevo miembro.", readonly: true },
      { name: "anuncios", topic: "Noticias y actualizaciones de CraftCode.", readonly: true },
      { name: "reglas", topic: "Reglas de la comunidad CraftCode.", readonly: true },
      { name: "enlaces", aliases: ["link"], topic: "Enlaces oficiales de CraftCode.", readonly: true },
      { name: "estado", topic: "Estado de la web, el panel y el bot de CraftCode.", readonly: true },
      { name: "equipo", aliases: ["staff-info"], topic: "Conoce al equipo detrás de CraftCode.", readonly: true },
    ],
  },
  {
    name: "💬 COMUNIDAD",
    aliases: ["GENERAL"],
    access: "verified",
    channels: [
      { name: "general", topic: "Conversa con la comunidad CraftCode." },
      { name: "charla", topic: "Habla de lo que quieras, sin salirte de las reglas." },
      { name: "presentaciones", topic: "Preséntate y cuéntanos qué estás construyendo." },
      { name: "sugerencias", topic: "Ideas y mejoras para CraftCode." },
      { name: "imagenes", aliases: ["imágenes"], topic: "Comparte capturas y proyectos.", media: true },
      { name: "memes", topic: "Memes y humor del desarrollo." },
      { name: "encuestas", aliases: ["polls"], topic: "Encuestas y votaciones de la comunidad." },
    ],
  },
  {
    name: "🛠️ CRAFTCODE",
    aliases: [],
    access: "verified",
    channels: [
      { name: "ayuda", topic: "Pide ayuda con CraftCode." },
      { name: "bugs", topic: "Reporta errores con pasos para reproducirlos." },
      { name: "mostrar-proyectos", aliases: ["showcase", "proyectos"], topic: "Enseña lo que hiciste con CraftCode." },
      { name: "solicitudes-admin", aliases: ["solicitudes-administrador", "postulate-admin"], topic: "¿Quieres ser administrador de CraftCode? Publica aquí tu solicitud." },
      { name: "recursos", topic: "Guías, enlaces y material útil." },
      { name: "tutoriales", aliases: ["guias", "guías"], topic: "Guías y tutoriales paso a paso de CraftCode." },
    ],
  },
  {
    name: TICKET_CATEGORY,
    aliases: ["SOPORTE", "TICKETS"],
    access: "info",
    channels: [
      { name: "abrir-ticket", aliases: ["tickets", "soporte"], topic: "Abre un ticket privado con el equipo de CraftCode.", readonly: true },
      { name: "faq", aliases: ["preguntas-frecuentes"], topic: "Respuestas rápidas sobre CraftCode.", readonly: true },
    ],
  },
  {
    name: "🎮 VOZ",
    aliases: ["VOZ"],
    access: "voice",
    channels: [
      { name: "VC General", voice: true },
      { name: "Boss", aliases: ["boss fight"], voice: true },
      { name: "VC 2", voice: true },
      { name: "Sala de estudio", voice: true },
      { name: "VC Programación", voice: true },
      { name: "VC Descanso", voice: true },
    ],
  },
  {
    name: "🏆 NIVELES",
    aliases: [],
    access: "verified",
    channels: [
      { name: "ranking", topic: "Consulta el ranking y tus recompensas.", readonly: true },
      { name: "roles", topic: "Elige tus roles con el menú de abajo.", readonly: true },
      { name: "comandos", topic: "Comandos disponibles del bot CraftCode.", readonly: true },
    ],
  },
  {
    name: "🛡️ STAFF",
    aliases: [],
    access: "staff",
    channels: [
      { name: "staff-chat", topic: "Coordinación del equipo de moderación." },
      { name: "moderacion", topic: "Registro de acciones de moderación.", readonly: true, staffOnlySend: true },
      { name: "registro-tickets", topic: "Registro de tickets cerrados.", readonly: true, staffOnlySend: true },
      { name: "registro-miembros", topic: "Registro de altas y bajas de miembros.", readonly: true, staffOnlySend: true },
    ],
  },
];

function findCategory(guild, def) {
  const names = [def.name, ...def.aliases].map((name) => name.toLowerCase());
  return guild.channels.cache.find(
    (channel) => channel.type === ChannelType.GuildCategory && names.includes(channel.name.toLowerCase()),
  );
}

function findChannel(guild, def, type) {
  const names = [def.name, ...(def.aliases ?? [])].map((name) => name.toLowerCase());
  return guild.channels.cache.find((channel) => channel.type === type && names.includes(channel.name.toLowerCase()));
}

async function ensureRole(guild, name, options = {}) {
  const existing = guild.roles.cache.find((role) => role.name === name && !role.managed);
  if (!existing) {
    const created = await guild.roles.create({
      name,
      color: options.color ?? 0,
      permissions: options.permissions ?? [],
      hoist: options.hoist ?? false,
      reason: "Configuración de CraftCode",
    });
    guild.roles.cache.set(created.id, created);
    return { role: created, created: true };
  }
  const patch = {};
  if (options.color !== undefined && existing.color !== options.color) patch.color = options.color;
  if (Object.keys(patch).length) await existing.edit(patch, "Configuración de CraftCode").catch(() => {});
  return { role: existing, created: false };
}

async function ensureRoles(guild) {
  // Same role as before (same id and channel permissions), now named "Registrado".
  const existingVerified = guild.roles.cache.find(
    (role) => (role.name === "Registrado" || role.name === "Verificado") && !role.managed,
  );
  let verified;
  if (existingVerified) {
    if (existingVerified.name !== "Registrado") {
      await existingVerified.edit({ name: "Registrado" }, "Configuración de CraftCode").catch(() => {});
    }
    verified = existingVerified;
  } else {
    verified = (await ensureRole(guild, "Registrado", { color: 0x2ecc71 })).role;
  }
  const moderador = (
    await ensureRole(guild, "Moderador", {
      color: 0xe74c3c,
      permissions: [P.KickMembers, P.ManageMessages, P.ModerateMembers, P.MoveMembers, P.ViewAuditLog],
      hoist: true,
    })
  ).role;

  const botHighest = guild.members.me?.roles.highest;
  if (botHighest && botHighest.position > 1 && moderador.position !== botHighest.position - 1) {
    await moderador.setPosition(botHighest.position - 1, { reason: "Configuración de CraftCode" }).catch(() => {});
  }

  for (const role of LEVEL_ROLES) await ensureRole(guild, role.name, { color: role.color });
  for (const role of SELF_ROLES) await ensureRole(guild, role.name, { color: role.color });

  return { verified, moderador };
}

function categoryOverwrites(guild, access, roles) {
  const everyone = guild.roles.everyone.id;
  if (access === "info") {
    return [
      { id: everyone, allow: [P.ViewChannel], deny: [P.SendMessages, P.SendMessagesInThreads] },
      { id: roles.verified.id, allow: [P.ViewChannel, P.ReadMessageHistory, P.AddReactions], deny: [P.SendMessages] },
    ];
  }
  if (access === "voice") {
    return [
      { id: everyone, deny: [P.ViewChannel, P.Connect, P.Speak] },
      { id: roles.verified.id, allow: [P.ViewChannel, P.Connect, P.Speak, P.UseVAD, P.Stream] },
    ];
  }
  if (access === "staff") {
    return [
      { id: everyone, deny: [P.ViewChannel] },
      { id: roles.moderador.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks] },
    ];
  }
  return [
    { id: everyone, deny: [P.ViewChannel, P.SendMessages, P.Connect] },
    { id: roles.verified.id, allow: TEXT_ALLOW },
  ];
}

async function applyReadonly(channel, guild, roles, staffOnlySend = false) {
  const everyone = guild.roles.everyone;
  await channel.permissionOverwrites
    .edit(everyone, {
      SendMessages: false,
      SendMessagesInThreads: false,
      CreatePublicThreads: false,
      CreatePrivateThreads: false,
    })
    .catch(() => {});
  await channel.permissionOverwrites
    .edit(roles.verified, {
      SendMessages: false,
      SendMessagesInThreads: false,
      CreatePublicThreads: false,
      CreatePrivateThreads: false,
    })
    .catch(() => {});
  if (staffOnlySend) {
    await channel.permissionOverwrites.edit(roles.moderador, { SendMessages: false }).catch(() => {});
  }
}

function rulesEmbed() {
  return new EmbedBuilder()
    .setTitle("📜 Reglas de CraftCode")
    .setDescription("Este servidor es un espacio para aprender, compartir y construir con CraftCode. Al quedarte aquí aceptas estas reglas.")
    .setColor(0xf4a15b)
    .addFields(
      { name: "1 · Respeto", value: "Trata a todos con respeto. No se permite acoso, insultos ni discriminación." },
      { name: "2 · Sin spam", value: "Nada de spam, publicidad ni enlaces no solicitados." },
      { name: "3 · Contenido apropiado", value: "Mantén los canales limpios: sin contenido NSFW, ilegal o engañoso." },
      { name: "4 · Canal correcto", value: "Pide ayuda en #ayuda, reporta errores en #bugs, comparte proyectos en #mostrar-proyectos y envía tu solicitud de administrador en #solicitudes-admin." },
      { name: "5 · Registro", value: "Regístrate o inicia sesión en la web con Discord para recibir el rol Registrado y desbloquear el resto del servidor." },
      { name: "6 · Decide el staff", value: "El equipo de moderación puede retirar contenido o miembros que incumplan las reglas." },
      { name: "7 · Tickets", value: "Para hablar en privado con el staff, abre un ticket en #abrir-ticket." },
      { name: "8 · Moderación", value: "El bot borra spam y menciones masivas. El staff puede advertir, silenciar, expulsar o bloquear." },
    )
    .setFooter({ text: RULES_FOOTER })
    .setTimestamp();
}

function commandsEmbed() {
  return new EmbedBuilder()
    .setTitle("🤖 Comandos de CraftCode")
    .setColor(0xf4a15b)
    .addFields(
      { name: "/rank [usuario]", value: "Muestra tu nivel, tu XP y tu puesto en el servidor." },
      { name: "/leaderboard", value: "Muestra el top 10 de miembros con más XP." },
      { name: "/roles", value: "Abre el menú para elegir tus roles de intereses." },
      { name: "/verificar", value: "Recibe un botón privado para registrarte con Discord y desbloquear los canales." },
      { name: "🔨 /warn · /warnings · /clear-warnings", value: "Añade, consulta y borra las advertencias de un miembro (staff)." },
      { name: "🔇 /timeout · /kick · /ban", value: "Silencia, expulsa o bloquea a un miembro. Avisa por privado y registra en #moderacion (staff)." },
      { name: "🧹 /clear [cantidad] [usuario]", value: "Borra hasta 100 mensajes del canal, de todos o de un solo miembro (staff)." },
      { name: "📊 /serverinfo · /userinfo · /avatar", value: "Datos del servidor, de un miembro (nivel y avisos) y su avatar." },
      { name: "🏓 /ping · /help", value: "Latencia del bot y lista completa de comandos." },
      { name: "/setup", value: "Crea o actualiza los canales, roles, tickets y paneles del servidor (administradores)." },
      { name: "🎫 Tickets", value: "Pulsa **Abrir ticket** en #abrir-ticket para hablar en privado con el staff." },
    )
    .setDescription(
      "Gana de **15 a 25 XP** por mensaje cada **30 segundos**. Al subir de nivel recibes roles automáticos.\nEl bot también borra spam y menciones masivas, y registra las altas y bajas en el canal de staff.",
    )
    .setFooter({ text: COMMANDS_FOOTER })
    .setTimestamp();
}

function faqEmbed() {
  const site = WEBSITE_URL.replace(/\/$/, "");
  return new EmbedBuilder()
    .setTitle("❓ Preguntas frecuentes")
    .setDescription(
      [
        "Respuestas rápidas sobre CraftCode. Si tu duda no está aquí, abre un ticket en #abrir-ticket.",
        "",
        "**¿Necesito un servidor externo?**",
        "No para empezar. CraftCode crea un servicio local en tu máquina al abrir la app.",
        "",
        "**¿Qué incluye la descarga?**",
        "Instalador NSIS y versión portable ZIP para Windows x64.",
        "",
        "**¿Cómo funcionan los diagramas?**",
        "Abre Diagrams, escribe el Mermaid o describe el diagrama y pulsa Generar con IA.",
        "",
        "**¿Auto Free es gratis?**",
        "Sí. Auto Free rota entre modelos gratuitos, con Nvidia primero, y cambia solo si uno falla.",
        "",
        "**¿Cómo abro un ticket?**",
        "Pulsa el botón **Abrir ticket** en #abrir-ticket y escribe en el canal privado que se crea.",
        "",
        `Más detalles en ${site}/preguntas`,
      ].join("\n"),
    )
    .setColor(0xf4a15b)
    .setFooter({ text: FAQ_FOOTER })
    .setTimestamp();
}

function estadoEmbed() {
  const site = WEBSITE_URL.replace(/\/$/, "");
  return new EmbedBuilder()
    .setTitle("🟢 Estado de CraftCode")
    .setDescription("Servicios activos y enlaces rápidos.")
    .setColor(0xf4a15b)
    .addFields(
      { name: "Web", value: `[craftcode-website.pages.dev](${site}/)` },
      { name: "Panel de sesiones", value: `[Abrir panel](${site}/dashboard)` },
      { name: "Descargas", value: `[Windows x64](${site}/descargar)` },
      { name: "Bot de Discord", value: "Activo · niveles, roles, tickets, moderación y avisos" },
    )
    .setFooter({ text: ESTADO_FOOTER })
    .setTimestamp();
}

function adminRequestsEmbed() {
  return new EmbedBuilder()
    .setTitle("🛡️ Solicitudes de administrador")
    .setDescription(
      [
        "¿Quieres ayudar a cuidar la comunidad de CraftCode? Publica tu solicitud en este canal.",
        "",
        "**Qué incluir**",
        "• Tu nombre de usuario en Discord y cuánto tiempo llevas en el servidor.",
        "• Tu disponibilidad (días y horas).",
        "• Tu experiencia moderando o administrando servidores.",
        "• Por qué quieres ser administrador de CraftCode.",
        "",
        "El staff revisa cada solicitud y responde aquí o por ticket. No compartas datos privados en público.",
      ].join("\n"),
    )
    .setColor(0xf4a15b)
    .setFooter({ text: ADMIN_REQUESTS_FOOTER })
    .setTimestamp();
}

function rankingEmbed() {
  const lines = LEVEL_ROLES.map((role) => `Nivel **${role.level}**`).join(" · ");
  return new EmbedBuilder()
    .setTitle("🏆 Sistema de niveles")
    .setDescription(
      [
        "Participa en el chat para ganar XP y subir de nivel.",
        "",
        "**Cómo funciona**",
        "• +15 a 25 XP por mensaje (un mensaje cada 30 segundos).",
        "• Al entrar o quedarte en el canal de voz **Boss** ganas XP extra, y escribiendo desde Boss ganas el doble.",
        "• Los niveles son infinitos. Los roles se entregan cada 5 niveles, del **Nivel 5** al **Nivel 100**.",
        "• Al llegar al **Nivel 100** recibes un premio especial. El ranking se actualiza solo.",
        "• Tu XP se guarda en el servidor y no se puede manipular.",
        "• Usa `/rank` para ver tu progreso y `/leaderboard` para el ranking.",
        "",
        "**Roles por nivel**",
        lines,
      ].join("\n"),
    )
    .setColor(0xf4a15b)
    .setFooter({ text: RANKING_FOOTER })
    .setTimestamp();
}

/** Creates or updates every channel, category, role and panel. Safe to run on every bot start. */
async function ensureServer(guild) {
  const changes = [];
  await guild.fetch();
  await guild.channels.fetch();
  await guild.roles.fetch();
  await guild.members.fetchMe().catch(() => {});
  const roles = await ensureRoles(guild);
  const everyone = guild.roles.everyone;

  const panelChannels = {};

  for (const plan of PLAN) {
    let category = findCategory(guild, plan);
    if (!category) {
      category = await guild.channels.create({
        name: plan.name,
        type: ChannelType.GuildCategory,
        reason: "Configuración de CraftCode",
      });
      guild.channels.cache.set(category.id, category);
      changes.push(`categoría creada: ${plan.name}`);
    } else if (category.name !== plan.name) {
      await category.setName(plan.name, "Configuración de CraftCode");
      changes.push(`categoría renombrada: ${plan.name}`);
    }

    await category.permissionOverwrites.set(categoryOverwrites(guild, plan.access, roles)).catch((error) => {
      console.error(`No se pudieron fijar permisos de ${plan.name}`, error);
    });

    for (const def of plan.channels) {
      const type = def.voice ? ChannelType.GuildVoice : ChannelType.GuildText;
      let channel = findChannel(guild, def, type);
      if (!channel && def.voice) {
        // allow matching existing text-like names loosely by alias only
        channel = undefined;
      }
      if (!channel) {
        channel = await guild.channels.create({
          name: def.name,
          type,
          parent: category.id,
          topic: type === ChannelType.GuildText ? def.topic : undefined,
          reason: "Configuración de CraftCode",
        });
        guild.channels.cache.set(channel.id, channel);
        changes.push(`canal creado: ${plan.name} / ${def.name}`);
      } else {
        if (channel.name !== def.name) {
          await channel.setName(def.name, "Configuración de CraftCode").catch(() => {});
          changes.push(`canal renombrado: ${def.name}`);
        }
        if (channel.parentId !== category.id) {
          await channel.setParent(category.id, { lockPermissions: false, reason: "Configuración de CraftCode" }).catch(() => {});
          changes.push(`canal movido: ${def.name} → ${plan.name}`);
        }
        if (type === ChannelType.GuildText && def.topic && channel.topic !== def.topic) {
          await channel.setTopic(def.topic, "Configuración de CraftCode").catch(() => {});
        }
      }

      if (def.voice) {
        await channel.lockPermissions().catch(() => {});
      } else {
        await channel.lockPermissions().catch(() => {});
        if (plan.access === "info" && def.readonly) await applyReadonly(channel, guild, roles);
        if (plan.access === "staff" && def.readonly) await applyReadonly(channel, guild, roles, true);
        if (plan.access === "verified" && def.readonly) await applyReadonly(channel, guild, roles);
        if (def.media) {
          await channel.permissionOverwrites
            .edit(roles.verified, { AttachFiles: true, EmbedLinks: true })
            .catch(() => {});
          await channel.permissionOverwrites.edit(everyone, { AttachFiles: false }).catch(() => {});
        }
      }

      if (["reglas", "roles", "comandos", "ranking", "faq", "estado", "abrir-ticket", "solicitudes-admin"].includes(def.name)) {
        panelChannels[def.name] = channel;
      }
    }
  }

  // Keep the existing stage channel in the voice category.
  const stage = guild.channels.cache.find((channel) => channel.type === ChannelType.GuildStageVoice);
  const voiceCategory = guild.channels.cache.find(
    (channel) => channel.type === ChannelType.GuildCategory && channel.name === "🎮 VOZ",
  );
  if (stage && voiceCategory && stage.parentId !== voiceCategory.id) {
    await stage.setParent(voiceCategory.id, { reason: "Configuración de CraftCode" }).catch(() => {});
    await stage.lockPermissions().catch(() => {});
    changes.push("escenario movido a VOZ");
  }

  // Repair any existing ticket channel that still inherits ViewChannel from the category.
  const ticketChannels = guild.channels.cache.filter(
    (channel) => channel.type === ChannelType.GuildText && isTicketChannel(channel),
  );
  for (const channel of ticketChannels.values()) {
    try {
      await enforceTicketOverwrites(channel, guild);
    } catch (error) {
      console.error(`No se pudieron fijar los permisos de ${channel.name}`, error);
    }
  }

  if (panelChannels.reglas) await upsertPanel(panelChannels.reglas, RULES_FOOTER, { embeds: [rulesEmbed()] });
  if (panelChannels.comandos) await upsertPanel(panelChannels.comandos, COMMANDS_FOOTER, { embeds: [commandsEmbed()] });
  if (panelChannels.ranking) await upsertPanel(panelChannels.ranking, RANKING_FOOTER, { embeds: [rankingEmbed()] });
  if (panelChannels.roles) await upsertPanel(panelChannels.roles, ROLES_FOOTER, rolesPanel());
  if (panelChannels.faq) await upsertPanel(panelChannels.faq, FAQ_FOOTER, { embeds: [faqEmbed()] });
  if (panelChannels.estado) await upsertPanel(panelChannels.estado, ESTADO_FOOTER, { embeds: [estadoEmbed()] });
  if (panelChannels["abrir-ticket"]) await upsertPanel(panelChannels["abrir-ticket"], TICKETS_FOOTER, ticketPanel());
  if (panelChannels["solicitudes-admin"])
    await upsertPanel(panelChannels["solicitudes-admin"], ADMIN_REQUESTS_FOOTER, { embeds: [adminRequestsEmbed()] });

  return changes.length ? changes : ["sin cambios"];
}

module.exports = { ensureServer, PLAN };
