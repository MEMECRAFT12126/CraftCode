-- Add the transcript parts (text, reasoning and tool parts) to each message.
-- The gateway ships parts serialized with the message so the cloud table stays
-- append-only and a message remains a single upsert.
ALTER TABLE session_messages ADD COLUMN parts TEXT NOT NULL DEFAULT '[]';