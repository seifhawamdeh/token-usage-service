CREATE TABLE IF NOT EXISTS projects (
    name TEXT PRIMARY KEY CHECK (length(trim(name)) > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO projects (name)
SELECT project FROM project_remotes WHERE trim(project) <> ''
UNION
SELECT project FROM project_cwds WHERE trim(project) <> ''
ON CONFLICT DO NOTHING;
