CREATE TABLE configuration_drafts (
  gamification_id INTEGER PRIMARY KEY REFERENCES gamifications(id) ON DELETE CASCADE,
  document_json TEXT NOT NULL,
  revision TEXT NOT NULL,
  published_revision TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE company_teams (
  public_id TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#1e7a3c',
  UNIQUE(company_id, name)
);
ALTER TABLE challenge_members ADD COLUMN team_id TEXT REFERENCES company_teams(public_id);
ALTER TABLE challenge_members ADD COLUMN role TEXT NOT NULL DEFAULT 'Comercial';
CREATE TABLE company_import_profiles (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  columns_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE company_session_revisions (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  revision TEXT NOT NULL
);
CREATE TABLE manual_badge_awards (
  gamification_id INTEGER NOT NULL REFERENCES gamifications(id) ON DELETE CASCADE,
  participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  badge_id TEXT NOT NULL,
  PRIMARY KEY(gamification_id, participant_id, badge_id)
);
CREATE TABLE admin_media (
  object_key TEXT PRIMARY KEY,
  gamification_id INTEGER NOT NULL REFERENCES gamifications(id) ON DELETE CASCADE
);
INSERT INTO company_teams(public_id, company_id, name)
SELECT lower(hex(randomblob(16))), p.company_id, trim(m.zone)
FROM challenge_members m JOIN participants p ON p.id=m.participant_id
WHERE trim(m.zone)<>'' GROUP BY p.company_id,trim(m.zone);
UPDATE challenge_members SET team_id=(SELECT t.public_id FROM company_teams t
JOIN participants p ON p.company_id=t.company_id
WHERE p.id=challenge_members.participant_id AND t.name=trim(challenge_members.zone));
