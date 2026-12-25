const up = async (queryInterface) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));
  if (tableSet.has('task_reference_materials')) return;

  await queryInterface.sequelize.query(`
    CREATE TABLE task_reference_materials (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      task_id BIGINT UNSIGNED NOT NULL,
      project_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(180) NOT NULL,
      material_type ENUM('file', 'github_link', 'api_doc', 'figma_link', 'reference_url') NOT NULL,
      external_url VARCHAR(500) NULL,
      file_name VARCHAR(255) NULL,
      storage_key VARCHAR(120) NULL,
      mime_type VARCHAR(120) NULL,
      file_size BIGINT UNSIGNED NULL,
      uploaded_by BIGINT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_trm_task_project (task_id, project_id),
      CONSTRAINT fk_trm_task FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_trm_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT fk_trm_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);
};

const down = async (queryInterface) => {
  await queryInterface.dropTable('task_reference_materials');
};

module.exports = { name: '024_task_reference_materials', up, down };
