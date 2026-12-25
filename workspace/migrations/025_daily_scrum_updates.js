const up = async (queryInterface) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));
  if (tableSet.has('daily_scrum_updates')) return;

  await queryInterface.sequelize.query(`
    CREATE TABLE daily_scrum_updates (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT UNSIGNED NOT NULL,
      project_id BIGINT UNSIGNED NOT NULL,
      team_id BIGINT UNSIGNED NULL,
      sprint_id BIGINT UNSIGNED NULL,
      team_scope_id BIGINT UNSIGNED AS (IFNULL(team_id, 0)) STORED,
      sprint_scope_id BIGINT UNSIGNED AS (IFNULL(sprint_id, 0)) STORED,
      scrum_date DATE NOT NULL,
      yesterday TEXT NOT NULL,
      today TEXT NOT NULL,
      blockers TEXT NULL,
      linked_task_id BIGINT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_scrum_user_proj_team_sprint_date (user_id, project_id, team_scope_id, sprint_scope_id, scrum_date),
      INDEX idx_scrum_project_date (project_id, scrum_date),
      INDEX idx_scrum_team_date (team_id, scrum_date),
      CONSTRAINT fk_scrum_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_scrum_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_scrum_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
      CONSTRAINT fk_scrum_sprint FOREIGN KEY (sprint_id) REFERENCES sprints(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
      CONSTRAINT fk_scrum_linked_task FOREIGN KEY (linked_task_id) REFERENCES tasks(id) ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
};

const down = async (queryInterface) => {
  await queryInterface.dropTable('daily_scrum_updates');
};

module.exports = { name: '025_daily_scrum_updates', up, down };
