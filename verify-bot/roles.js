const {
  ActionRowBuilder,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require("discord.js");

// Self-assigned interest roles. Setup creates the matching server roles.
const SELF_ROLES = [
  { name: "JavaScript", emoji: "🟨", color: 0xf7df1e },
  { name: "TypeScript", emoji: "🔷", color: 0x3178c6 },
  { name: "Python", emoji: "🐍", color: 0x3776ab },
  { name: "Rust", emoji: "🦀", color: 0xdea584 },
  { name: "C#", emoji: "🎯", color: 0x68217a },
  { name: "Java", emoji: "☕", color: 0xe76f00 },
  { name: "Go", emoji: "🐹", color: 0x00add8 },
  { name: "PHP", emoji: "🐘", color: 0x777bb4 },
  { name: "Ruby", emoji: "💎", color: 0xcc342d },
  { name: "Web", emoji: "🌐", color: 0x62e3d0 },
  { name: "IA", emoji: "🤖", color: 0xff9d5c },
  { name: "CraftAuth", emoji: "🔐", color: 0x7b3cff },
];

const ROLES_FOOTER = "CraftCode · Roles";

function rolesPanel() {
  const embed = new EmbedBuilder()
    .setTitle("Elige tus roles")
    .setDescription(
      [
        "Personaliza tu perfil con los temas que más te interesan.",
        "Selecciona una o varias opciones en el menú de abajo. Puedes cambiarlas cuando quieras.",
        "",
        "Los **roles de nivel** se otorgan solos al participar en el servidor.",
      ].join("\n"),
    )
    .setColor(0xf4a15b)
    .addFields({
      name: "Roles de nivel",
      value: ["Iniciado · nivel 5", "Programador · nivel 10", "Experto · nivel 20", "Maestro · nivel 35", "Leyenda · nivel 50"].join("\n"),
    })
    .setFooter({ text: ROLES_FOOTER });

  const menu = new StringSelectMenuBuilder()
    .setCustomId("selfroles")
    .setPlaceholder("Selecciona tus intereses")
    .setMinValues(0)
    .setMaxValues(SELF_ROLES.length)
    .addOptions(
      SELF_ROLES.map((role) =>
        new StringSelectMenuOptionBuilder().setLabel(`${role.emoji} ${role.name}`).setValue(role.name),
      ),
    );

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

async function handleSelfRole(interaction) {
  if (!interaction.guild || !interaction.member) {
    await interaction.reply({ content: "Solo disponible en el servidor.", flags: MessageFlags.Ephemeral });
    return;
  }

  const selected = new Set(interaction.values ?? []);
  const changes = [];

  for (const config of SELF_ROLES) {
    const role = interaction.guild.roles.cache.find((item) => item.name === config.name && !item.managed);
    if (!role) continue;
    const has = interaction.member.roles.cache.has(role.id);
    const wants = selected.has(config.name);
    if (wants && !has) {
      await interaction.member.roles.add(role, "Rol de interés").catch(() => {});
      changes.push(`+ ${config.name}`);
    }
    if (!wants && has) {
      await interaction.member.roles.remove(role, "Rol de interés").catch(() => {});
      changes.push(`- ${config.name}`);
    }
  }

  await interaction.reply({
    content: changes.length ? `Roles actualizados ✅\n${changes.join("\n")}` : "Tus roles ya estaban al día ✅",
    flags: MessageFlags.Ephemeral,
  });
}

module.exports = { SELF_ROLES, ROLES_FOOTER, rolesPanel, handleSelfRole };
