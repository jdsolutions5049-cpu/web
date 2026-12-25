const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  Project,
  ProjectMember,
  Team,
  TeamMember,
  ProjectOfficialDocument,
  ProjectDocumentGrant,
  ProjectDocumentAccessLog,
  ProjectConversation,
  ProjectConversationParticipant,
  ProjectMessage,
  Notification,
} = require('../models');
const { OFFICIAL_DOC_DIR } = require('../middleware/upload');
const { recordAuditEvent, formatIstTimestamp } = require('../services/auditService');
const { enqueueEmail, getWorkspaceBaseUrl } = require('../services/mailService');
const {
  getUserProjectScope,
  canAccessOfficialDocument,
  canAccessConversation,
  canDirectMessagePairInProject,
  resolveContextualProjectRoleLabel,
} = require('../services/projectScopeService');

const AUDIENCE_TYPES = ['ProjectTeam', 'SelectedTeam', 'EntireProject', 'OwnerShare', 'SelectedMembers', 'PrivateDraft'];

const resolveDocFileType = (ext) => {
  if (ext === '.pdf') return 'PDF';
  if (ext === '.doc') return 'DOC';
  return 'DOCX';
};

exports.uploadAudienceOfficialDoc = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canUploadOfficialDocs) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager or Super Admin may upload official documents.' });
    }
    const { project } = scope;
    if (!req.file) {
      return res.redirect(`${basePath}/projects/${project.id}?error=Select+a+valid+PDF,+DOC,+or+DOCX+file.`);
    }

    const DOC_CATEGORIES = [
      'Project Brief',
      'SRS',
      'BRD',
      'Technical Architecture',
      'API Documentation',
      'Database Schema',
      'UI/UX Designs',
      'Reference Materials',
      'Other Project Documents',
    ];
    const title = String(req.body.title || req.file.originalname || 'Official Document').trim().slice(0, 180);
    const documentCategory = DOC_CATEGORIES.includes(req.body.documentCategory) ? req.body.documentCategory : 'Other Project Documents';
    const description = String(req.body.description || '').trim().slice(0, 500) || null;
    const audienceType = AUDIENCE_TYPES.includes(req.body.audienceType) ? req.body.audienceType : 'ProjectTeam';
    const teamId = audienceType === 'SelectedTeam' && req.body.teamId ? Number(req.body.teamId) : null;
    const notifyImportantEmail = req.body.notifyEmail === '1' || req.body.notifyEmail === 'true';

    if (audienceType === 'SelectedTeam' && (!teamId || !(await Team.findOne({ where: { id: teamId, projectId: project.id, status: 'active' } })))) {
      return res.redirect(`${basePath}/projects/${project.id}?error=Select+a+valid+active+project+team+for+Selected+Team+audience.`);
    }

    const rawGrantIds = []
      .concat(req.body.selectedMemberIds || [])
      .concat(req.body.ownerRecipientIds || [])
      .map((v) => Number(v))
      .filter((v) => Number.isInteger(v) && v > 0);

    const ext = path.extname(req.file.originalname).toLowerCase();
    const prevLatest = await ProjectOfficialDocument.findOne({
      where: { projectId: project.id, title },
      order: [['versionNumber', 'DESC']],
    });
    const versionNumber = prevLatest ? Number(prevLatest.versionNumber) + 1 : 1;

    const doc = await sequelize.transaction(async (transaction) => {
      const created = await ProjectOfficialDocument.create({
        projectId: project.id,
        title,
        documentCategory,
        fileType: resolveDocFileType(ext),
        description,
        fileName: req.file.originalname.slice(0, 255),
        storageKey: req.file.filename,
        mimeType: req.file.mimetype,
        fileSize: req.file.size,
        versionNumber,
        visibility: ['OwnerShare', 'PrivateDraft'].includes(audienceType) ? 'AdminAndPM' : 'ProjectTeam',
        audienceType,
        teamId,
        parentDocumentId: prevLatest ? (prevLatest.parentDocumentId || prevLatest.id) : null,
        uploadedBy: req.wsUser.id,
      }, { transaction });

      if ((audienceType === 'OwnerShare' || audienceType === 'SelectedMembers') && rawGrantIds.length) {
        const uniqueGrantIds = Array.from(new Set(rawGrantIds));
        const grantSource = audienceType === 'OwnerShare' ? 'owner' : 'explicit';
        await ProjectDocumentGrant.bulkCreate(
          uniqueGrantIds.map((uid) => ({
            documentId: created.id,
            userId: uid,
            grantedBy: req.wsUser.id,
            grantSource,
            createdAt: new Date(),
          })),
          { transaction, ignoreDuplicates: true }
        );
      }

      await ProjectDocumentAccessLog.create({
        documentId: created.id,
        userId: req.wsUser.id,
        action: versionNumber > 1 ? 'version' : 'upload',
        details: `Audience: ${audienceType}${teamId ? ` (Team #${teamId})` : ''}, v${versionNumber}`,
        createdAt: new Date(),
      }, { transaction });

      return created;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'OFFICIAL_DOC_UPLOADED',
      module: 'documents',
      targetType: 'project',
      targetId: project.id,
      newValue: { documentId: doc.id, title: doc.title, versionNumber, audienceType },
    });

    // Resolve exact intended audience for notifications (never notify PrivateDraft or unauthorized users)
    let recipientIds = [];
    if (audienceType === 'OwnerShare' || audienceType === 'SelectedMembers') {
      recipientIds = Array.from(new Set(rawGrantIds));
    } else if (audienceType === 'SelectedTeam' && teamId) {
      const [team, tMembers] = await Promise.all([
        Team.findByPk(teamId, { attributes: ['teamLeadId'] }),
        TeamMember.findAll({ where: { teamId }, attributes: ['userId'] }),
      ]);
      recipientIds = Array.from(new Set([
        ...(team?.teamLeadId ? [team.teamLeadId] : []),
        ...tMembers.map((m) => m.userId),
      ]));
    } else if (audienceType === 'ProjectTeam' || audienceType === 'EntireProject') {
      const [pMembers, pTeams] = await Promise.all([
        ProjectMember.findAll({ where: { projectId: project.id }, attributes: ['userId'] }),
        Team.findAll({ where: { projectId: project.id, status: 'active' }, include: [{ model: TeamMember, as: 'teamMemberships', attributes: ['userId'] }] }),
      ]);
      const set = new Set(pMembers.map((m) => m.userId));
      pTeams.forEach((t) => {
        if (t.teamLeadId) set.add(t.teamLeadId);
        (t.teamMemberships || []).forEach((m) => set.add(m.userId));
      });
      recipientIds = Array.from(set);
    }
    recipientIds = recipientIds.filter((uid) => Number(uid) !== Number(req.wsUser.id));

    if (recipientIds.length) {
      const recipients = await User.findAll({ where: { id: recipientIds, status: 'active' }, attributes: ['id', 'fullName', 'email'] });
      for (const u of recipients) {
        await Notification.create({
          userId: u.id,
          senderUserId: req.wsUser.id,
          title: `Document Shared: ${doc.title} (v${doc.versionNumber})`,
          message: `${req.wsUser.fullName} shared "${doc.title}" in ${project.projectCode} (${audienceType}).`,
          linkPath: `/projects/${project.id}`,
          notificationType: 'system',
          priority: 'Normal',
          deliveryStatus: 'InApp',
        }).catch(() => {});
        if (notifyImportantEmail && u.email) {
          await enqueueEmail({
            recipientEmail: u.email,
            recipientUserId: u.id,
            templateKey: 'document_shared',
            vars: {
              recipientName: u.fullName,
              docTitle: doc.title,
              versionNumber: doc.versionNumber,
              projectCode: project.projectCode,
              projectName: project.name,
              audienceLabel: audienceType,
              docUrl: `${getWorkspaceBaseUrl()}/projects/${project.id}`,
            },
            relatedType: 'project',
            relatedId: project.id,
            triggeredBy: req.wsUser.id,
          }).catch(() => {});
        }
      }
    }

    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`Official document "${doc.title}" (v${doc.versionNumber}) uploaded.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.downloadOfficialDocScoped = async (req, res, next) => {
  try {
    const doc = await ProjectOfficialDocument.findByPk(req.params.docId);
    if (!doc) return res.status(404).send('Document not found.');

    const allowed = await canAccessOfficialDocument(req.wsUser.id, doc, req.wsUser.roles);
    if (!allowed) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You do not have permission to access this document.' });
    }

    const filePath = path.join(OFFICIAL_DOC_DIR, path.basename(doc.storageKey));
    if (!fs.existsSync(filePath)) return res.status(404).send('File missing on storage.');

    await ProjectDocumentAccessLog.create({
      documentId: doc.id,
      userId: req.wsUser.id,
      action: 'download',
      details: `Downloaded v${doc.versionNumber}`,
      createdAt: new Date(),
    }).catch(() => {});

    return res.download(filePath, doc.fileName);
  } catch (error) {
    next(error);
  }
};

// ==================== PROJECT MESSAGING WORKSPACE ====================
const isSuperAdminUser = (roles = []) => (roles || []).some((r) => (typeof r === 'string' ? r : r?.slug) === 'super_admin');

const getAccessibleUserProjects = async (userId, userRoles = []) => {
  if (isSuperAdminUser(userRoles)) {
    return Project.findAll({ order: [['updatedAt', 'DESC']] });
  }
  const [memberRows, teamRows, ledTeams, ownedProjects] = await Promise.all([
    ProjectMember.findAll({ where: { userId }, attributes: ['projectId'] }),
    TeamMember.findAll({ where: { userId }, attributes: ['teamId'] }),
    Team.findAll({ where: { teamLeadId: userId, status: 'active' }, attributes: ['projectId'] }),
    Project.findAll({
      where: { [Op.or]: [{ projectManagerId: userId }, { teamLeadId: userId }] },
      attributes: ['id'],
    }),
  ]);
  const ids = new Set(ownedProjects.map((p) => p.id));
  memberRows.forEach((r) => ids.add(r.projectId));
  ledTeams.forEach((t) => { if (t.projectId) ids.add(t.projectId); });
  const teamIds = teamRows.map((r) => r.teamId);
  if (teamIds.length) {
    const [legacyProjs, scopedTeams] = await Promise.all([
      Project.findAll({ where: { teamId: { [Op.in]: teamIds } }, attributes: ['id'] }),
      Team.findAll({ where: { id: { [Op.in]: teamIds }, projectId: { [Op.ne]: null } }, attributes: ['projectId'] }),
    ]);
    legacyProjs.forEach((p) => ids.add(p.id));
    scopedTeams.forEach((t) => { if (t.projectId) ids.add(t.projectId); });
  }
  const projectIds = Array.from(ids);
  if (!projectIds.length) return [];
  return Project.findAll({ where: { id: { [Op.in]: projectIds } }, order: [['updatedAt', 'DESC']] });
};

exports.messagesHub = async (req, res, next) => {
  try {
    const userId = req.wsUser.id;
    const myProjects = await getAccessibleUserProjects(userId, req.wsUser.roles);
    const selectedProjectId = req.query.projectId ? Number(req.query.projectId) : (myProjects[0]?.id || null);
    const searchQuery = String(req.query.q || '').trim();

    let selectedProject = null;
    let conversations = [];
    let activeConversation = null;
    let messages = [];
    let peers = [];
    let attachableDocs = [];
    let projectTeams = [];
    let visibleProjectTeams = [];
    let projectManager = null;
    let currentProjectRole = 'Workspace Member';

    if (selectedProjectId && myProjects.some((p) => p.id === selectedProjectId)) {
      selectedProject = myProjects.find((p) => p.id === selectedProjectId);

      // Ensure default Project Team Chat exists
      let projChat = await ProjectConversation.findOne({
        where: { projectId: selectedProject.id, conversationType: 'project_chat' },
      });
      if (!projChat) {
        projChat = await ProjectConversation.create({
          projectId: selectedProject.id,
          conversationType: 'project_chat',
          title: `${selectedProject.projectCode} — Project Team Chat`,
          createdBy: selectedProject.projectManagerId || userId,
        });
      }

      const [allConvs, pMembers, pTeams, rawDocs, currentScope, assignedProjectManager] = await Promise.all([
        ProjectConversation.findAll({
          where: { projectId: selectedProject.id },
          include: [
            { model: Team, as: 'team', attributes: ['id', 'name'] },
            { model: ProjectConversationParticipant, as: 'participants', include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }] },
          ],
          order: [['conversationType', 'ASC'], ['updatedAt', 'DESC']],
        }),
        ProjectMember.findAll({
          where: { projectId: selectedProject.id },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username', 'status'] }],
        }),
        Team.findAll({
          where: { projectId: selectedProject.id, status: 'active' },
          include: [
            { model: User, as: 'teamLead', attributes: ['id', 'fullName', 'username'] },
            { model: TeamMember, as: 'teamMemberships', include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }] },
          ],
        }),
        ProjectOfficialDocument.findAll({ where: { projectId: selectedProject.id }, order: [['createdAt', 'DESC']], limit: 30 }),
        getUserProjectScope(userId, selectedProject.id, req.wsUser.roles),
        selectedProject.projectManagerId
          ? User.findByPk(selectedProject.projectManagerId, { attributes: ['id', 'fullName', 'username'] })
          : Promise.resolve(null),
      ]);

      projectTeams = pTeams;
      projectManager = assignedProjectManager;
      currentProjectRole = resolveContextualProjectRoleLabel(currentScope, req.wsUser.roles);

      // The context rail must never be a directory for unrelated teams. PMs and
      // Super Admins can see the whole project; everyone else sees only their
      // appointed or active team context.
      const canSeeAllProjectTeams = isSuperAdminUser(req.wsUser.roles) || currentScope?.isAssignedPm;
      visibleProjectTeams = canSeeAllProjectTeams
        ? pTeams
        : pTeams.filter((team) => (
          Number(team.teamLeadId) === Number(userId)
          || (team.teamMemberships || []).some((member) => Number(member.userId) === Number(userId))
        ));

      // Build peer list strictly from active members of this same project
      const peerMap = new Map();
      if (selectedProject.projectManagerId && selectedProject.projectManagerId !== userId) {
        const pm = await User.findByPk(selectedProject.projectManagerId, { attributes: ['id', 'fullName', 'username'] });
        if (pm) peerMap.set(pm.id, pm);
      }
      pMembers.forEach((m) => { if (m.user && m.user.id !== userId) peerMap.set(m.user.id, m.user); });
      pTeams.forEach((t) => {
        if (t.teamLead && t.teamLead.id !== userId) peerMap.set(t.teamLead.id, t.teamLead);
        (t.teamMemberships || []).forEach((m) => { if (m.user && m.user.id !== userId) peerMap.set(m.user.id, m.user); });
      });
      const candidatePeers = Array.from(peerMap.values());
      const allowedPeerFlags = await Promise.all(
        candidatePeers.map((p) => canDirectMessagePairInProject(selectedProject.id, userId, p.id, req.wsUser.roles))
      );
      const projectMembershipByUserId = new Map(
        pMembers.map((member) => [Number(member.userId), member])
      );
      const contextualPeerLabel = (peer) => {
        if (Number(peer.id) === Number(selectedProject.projectManagerId)) return 'Project Manager — Assigned Project';
        const ledTeams = visibleProjectTeams.filter((team) => Number(team.teamLeadId) === Number(peer.id));
        if (ledTeams.length) return `Team Lead — ${ledTeams.map((team) => team.name).join(', ')}`;
        const memberTeams = visibleProjectTeams.filter((team) => (
          (team.teamMemberships || []).some((member) => Number(member.userId) === Number(peer.id))
        ));
        const projectRole = projectMembershipByUserId.get(Number(peer.id))?.roleInProject;
        if (projectRole && memberTeams.length) return `${projectRole} — ${memberTeams.map((team) => team.name).join(', ')}`;
        return projectRole || (memberTeams.length ? `Team Member — ${memberTeams.map((team) => team.name).join(', ')}` : 'Authorized Project Member');
      };
      peers = candidatePeers
        .filter((_, idx) => allowedPeerFlags[idx])
        .map((peer) => ({ ...peer.get({ plain: true }), contextualRole: contextualPeerLabel(peer) }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));

      for (const c of allConvs) {
        if (await canAccessConversation(userId, c, req.wsUser.roles)) {
          const latestMsg = await ProjectMessage.findOne({ where: { conversationId: c.id }, order: [['createdAt', 'DESC']] });
          const myPart = (c.participants || []).find((p) => p.userId === userId);
          const unreadCount = await ProjectMessage.count({
            where: {
              conversationId: c.id,
              senderUserId: { [Op.ne]: userId },
              ...(myPart?.lastReadAt ? { createdAt: { [Op.gt]: myPart.lastReadAt } } : {}),
            },
          });
          const directPeer = c.conversationType === 'direct_message'
            ? (c.participants || []).find((participant) => (
              participant.isActive && Number(participant.userId) !== Number(userId)
            ))?.user
            : null;
          conversations.push({
            conv: c,
            latestMsg,
            unreadCount,
            directPeer: directPeer
              ? { ...directPeer.get({ plain: true }), contextualRole: contextualPeerLabel(directPeer) }
              : null,
          });
        }
      }

      for (const d of rawDocs) {
        if (await canAccessOfficialDocument(userId, d, req.wsUser.roles)) {
          attachableDocs.push(d);
        }
      }

      // Do not force-select a conversation. This preserves a useful empty state
      // after a project switch and avoids making a private thread appear open by
      // default; the user explicitly chooses a channel or DM.
      const requestedConvId = req.query.convId ? Number(req.query.convId) : null;
      if (requestedConvId) {
        const found = conversations.find((item) => item.conv.id === requestedConvId);
        if (found) {
          activeConversation = found.conv;
          const msgWhere = { conversationId: activeConversation.id };
          if (searchQuery) msgWhere.body = { [Op.like]: `%${searchQuery}%` };
          messages = await ProjectMessage.findAll({
            where: msgWhere,
            include: [
              { model: User, as: 'sender', attributes: ['id', 'fullName', 'username'] },
              { model: ProjectOfficialDocument, as: 'attachmentDoc', attributes: ['id', 'title', 'versionNumber'] },
            ],
            order: [['createdAt', 'ASC']],
            limit: 120,
          });
          await ProjectConversationParticipant.upsert({
            conversationId: activeConversation.id,
            userId,
            isActive: true,
            lastReadAt: new Date(),
          });
        }
      }
    }

    res.render('work/messages', {
      title: 'Project Messages',
      myProjects,
      selectedProject,
      conversations,
      activeConversation,
      messages,
      peers,
      attachableDocs,
      projectTeams,
      visibleProjectTeams,
      projectManager,
      currentProjectRole,
      searchQuery,
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.startDirectMessage = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const projectId = Number(req.body.projectId);
    const peerUserId = Number(req.body.peerUserId);
    const userId = req.wsUser.id;
    if (!projectId || !peerUserId || peerUserId === userId) {
      return res.redirect(`${basePath}/work/messages?error=Select+a+valid+project+teammate.`);
    }

    const canDm = await canDirectMessagePairInProject(projectId, userId, peerUserId, req.wsUser.roles);
    if (!canDm) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Direct messages require common active team membership, an active Team Lead appointment for that team, or assigned Project Manager / Super Admin authority.',
      });
    }

    // Find existing DM conversation between these exact two users in this project
    const candidateConvs = await ProjectConversation.findAll({
      where: { projectId, conversationType: 'direct_message' },
      include: [{ model: ProjectConversationParticipant, as: 'participants' }],
    });
    let dm = candidateConvs.find((c) => {
      const activeIds = (c.participants || []).filter((p) => p.isActive).map((p) => p.userId);
      return activeIds.length === 2 && activeIds.includes(userId) && activeIds.includes(peerUserId);
    });

    if (!dm) {
      const peer = await User.findByPk(peerUserId, { attributes: ['id', 'fullName'] });
      dm = await sequelize.transaction(async (transaction) => {
        const created = await ProjectConversation.create({
          projectId,
          conversationType: 'direct_message',
          title: `${req.wsUser.fullName} ↔ ${peer ? peer.fullName : 'Member'}`,
          createdBy: userId,
        }, { transaction });
        await ProjectConversationParticipant.bulkCreate([
          { conversationId: created.id, userId, isActive: true, lastReadAt: new Date(), joinedAt: new Date() },
          { conversationId: created.id, userId: peerUserId, isActive: true, joinedAt: new Date() },
        ], { transaction });
        return created;
      });
    }

    res.redirect(`${basePath}/work/messages?projectId=${projectId}&convId=${dm.id}`);
  } catch (error) {
    next(error);
  }
};

exports.sendMessage = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const conv = await ProjectConversation.findByPk(req.params.convId);
    if (!conv) return res.redirect(`${basePath}/work/messages?error=Conversation+not+found.`);
    const allowed = await canAccessConversation(req.wsUser.id, conv, req.wsUser.roles);
    if (!allowed) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized in this conversation.' });
    }

    const body = String(req.body.body || '').trim().slice(0, 4000);
    if (!body) return res.redirect(`${basePath}/work/messages?projectId=${conv.projectId}&convId=${conv.id}&error=Message+cannot+be+empty.`);

    let attachmentDocId = req.body.attachmentDocId ? Number(req.body.attachmentDocId) : null;
    if (attachmentDocId) {
      const doc = await ProjectOfficialDocument.findByPk(attachmentDocId);
      if (!doc || doc.projectId !== conv.projectId || !(await canAccessOfficialDocument(req.wsUser.id, doc, req.wsUser.roles))) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You cannot attach a restricted document.' });
      }
    }

    // Parse @username mentions
    const mentionMatches = Array.from(new Set((body.match(/@([a-zA-Z0-9._-]+)/g) || []).map((m) => m.slice(1))));
    const mentionedUsers = mentionMatches.length
      ? await User.findAll({ where: { username: { [Op.in]: mentionMatches }, status: 'active' }, attributes: ['id', 'username'] })
      : [];

    const msg = await ProjectMessage.create({
      conversationId: conv.id,
      senderUserId: req.wsUser.id,
      body,
      attachmentDocId,
      mentionsJson: mentionedUsers.map((u) => u.id),
      deliveryStatus: 'sent',
      createdAt: new Date(),
    });
    await conv.update({ updatedAt: new Date() });

    // In-app notifications for DM recipient or @mentions (never expose private content in email)
    if (conv.conversationType === 'direct_message') {
      const parts = await ProjectConversationParticipant.findAll({ where: { conversationId: conv.id, isActive: true } });
      for (const p of parts) {
        if (p.userId !== req.wsUser.id) {
          await Notification.create({
            userId: p.userId,
            senderUserId: req.wsUser.id,
            title: `New Direct Message from ${req.wsUser.fullName}`,
            message: 'You received a new project direct message.',
            linkPath: `/work/messages?projectId=${conv.projectId}&convId=${conv.id}`,
            notificationType: 'system',
            priority: 'Normal',
            deliveryStatus: 'InApp',
          }).catch(() => {});
        }
      }
    }
    for (const mu of mentionedUsers) {
      if (mu.id !== req.wsUser.id) {
        await Notification.create({
          userId: mu.id,
          senderUserId: req.wsUser.id,
          title: `Mentioned in ${conv.title}`,
          message: `${req.wsUser.fullName} mentioned you in a project conversation.`,
          linkPath: `/work/messages?projectId=${conv.projectId}&convId=${conv.id}`,
          notificationType: 'system',
          priority: 'Normal',
          deliveryStatus: 'InApp',
        }).catch(() => {});
      }
    }

    if (req.headers.accept && req.headers.accept.includes('application/json')) {
      return res.json({ ok: true, messageId: msg.id });
    }
    res.redirect(`${basePath}/work/messages?projectId=${conv.projectId}&convId=${conv.id}`);
  } catch (error) {
    next(error);
  }
};

exports.pollMessages = async (req, res, next) => {
  try {
    const conv = await ProjectConversation.findByPk(req.params.convId);
    if (!conv || !(await canAccessConversation(req.wsUser.id, conv, req.wsUser.roles))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const afterId = Number(req.query.afterId) || 0;
    const msgs = await ProjectMessage.findAll({
      where: { conversationId: conv.id, ...(afterId ? { id: { [Op.gt]: afterId } } : {}) },
      include: [{ model: User, as: 'sender', attributes: ['id', 'fullName', 'username'] }],
      order: [['id', 'ASC']],
      limit: 50,
    });
    res.json({ messages: msgs });
  } catch (error) {
    next(error);
  }
};
