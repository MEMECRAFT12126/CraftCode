const { EmbedBuilder } = require("discord.js");

/** Creates or edits the bot's panel message (identified by embed footer) so restarts never duplicate it. */
async function upsertPanel(channel, footer, payload, { find = true } = {}) {
  if (!channel || !channel.isTextBased?.()) return null;
  if (find) {
    const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
    const existing = recent?.find(
      (message) => message.author?.id === channel.client.user?.id && message.embeds?.some((embed) => embed.footer?.text === footer),
    );
    if (existing) {
      await existing.edit(payload);
      return existing;
    }
  }
  return channel.send(payload);
}

function brandEmbed(title, footer) {
  return new EmbedBuilder().setTitle(title).setColor(0xf4a15b).setFooter({ text: footer }).setTimestamp();
}

module.exports = { upsertPanel, brandEmbed };
