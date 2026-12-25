const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('user_skills')) {
    await queryInterface.createTable('user_skills', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      skill_name: { type: DataTypes.STRING(100), allowNull: false },
      category: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Technical' },
      proficiency: {
        type: DataTypes.ENUM('Beginner', 'Intermediate', 'Advanced', 'Expert'),
        allowNull: false,
        defaultValue: 'Intermediate',
      },
      experience_months: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      verification_status: {
        type: DataTypes.ENUM('Pending', 'Verified'),
        allowNull: false,
        defaultValue: 'Pending',
      },
      verified_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      verified_at: { type: DataTypes.DATE, allowNull: true },
      evidence_url: { type: DataTypes.STRING(500), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('user_skills', ['user_id'], { name: 'idx_us_user' });
    await queryInterface.addIndex('user_skills', ['skill_name'], { name: 'idx_us_skill' });
  }

  if (!tableSet.has('employee_onboarding_items')) {
    await queryInterface.createTable('employee_onboarding_items', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      employee_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      category: {
        type: DataTypes.ENUM('Department & Manager', 'Access & Accounts', 'Documents', 'Orientation'),
        allowNull: false,
      },
      title: { type: DataTypes.STRING(180), allowNull: false },
      is_completed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      completed_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      completed_at: { type: DataTypes.DATE, allowNull: true },
      acknowledged_by_employee: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      acknowledged_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('employee_onboarding_items', ['employee_id'], { name: 'idx_eoi_emp' });
  }

  if (!tableSet.has('employee_exits')) {
    await queryInterface.createTable('employee_exits', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      employee_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      last_working_date: { type: DataTypes.DATEONLY, allowNull: false },
      exit_reason: { type: DataTypes.STRING(255), allowNull: false },
      handover_completed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      tasks_cleared: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      assets_cleared: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      hr_cleared: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      status: {
        type: DataTypes.ENUM('Initiated', 'Clearance Pending', 'Finalized'),
        allowNull: false,
        defaultValue: 'Initiated',
      },
      initiated_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      finalized_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      finalized_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('employee_exits', ['employee_id'], { name: 'idx_ee_emp' });
  }

  if (!tableSet.has('knowledge_articles')) {
    await queryInterface.createTable('knowledge_articles', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      title: { type: DataTypes.STRING(180), allowNull: false },
      category: {
        type: DataTypes.ENUM('Policies', 'SOPs', 'WFH Guidelines', 'Technical Standards', 'Employee Handbook', 'Intern Guidelines'),
        allowNull: false,
      },
      content: { type: DataTypes.TEXT, allowNull: false },
      is_published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('knowledge_articles', ['category'], { name: 'idx_ka_category' });
  }

  if (!tableSet.has('company_assets')) {
    await queryInterface.createTable('company_assets', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      asset_tag: { type: DataTypes.STRING(60), allowNull: false, unique: true },
      equipment_name: { type: DataTypes.STRING(150), allowNull: false },
      category: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Laptop' },
      assigned_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: {
        type: DataTypes.ENUM('Available', 'Assigned', 'Returned', 'Maintenance'),
        allowNull: false,
        defaultValue: 'Available',
      },
      issued_at: { type: DataTypes.DATE, allowNull: true },
      returned_at: { type: DataTypes.DATE, allowNull: true },
      notes: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('company_assets', ['assigned_user_id'], { name: 'idx_ca_user' });
  }

  if (!tableSet.has('project_risks')) {
    await queryInterface.createTable('project_risks', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      item_type: { type: DataTypes.ENUM('Risk', 'Issue'), allowNull: false, defaultValue: 'Risk' },
      title: { type: DataTypes.STRING(180), allowNull: false },
      severity: { type: DataTypes.ENUM('Low', 'Medium', 'High', 'Critical'), allowNull: false, defaultValue: 'Medium' },
      mitigation_plan: { type: DataTypes.TEXT, allowNull: true },
      owner_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: { type: DataTypes.ENUM('Open', 'Mitigating', 'Resolved', 'Closed'), allowNull: false, defaultValue: 'Open' },
      due_date: { type: DataTypes.DATEONLY, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_risks', ['project_id'], { name: 'idx_pr_project' });
  }
};

module.exports = {
  name: '014_milestone4_skills_operations',
  up,
};
