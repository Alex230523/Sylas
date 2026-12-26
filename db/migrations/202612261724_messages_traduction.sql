-- V7 MSG9, étape 17D (ADR 0067) : « Traduire ce fil ». Seul le choix est gardé ; une traduction n'est jamais enregistrée.
ALTER TABLE message_threads ADD COLUMN translate_at timestamptz;
