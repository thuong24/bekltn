import { Router } from 'express';
import { authenticate, requireRole } from '../middlewares/auth.middleware';
import {
  getLecturersQuota, approveQuota, setQuota,
  assignReviewer, assignCouncilMembers, createCouncil, assignStudentToCouncil,
  getScoreStats, getRevisionStats, updateFinalStatus, getAllStudents,
  importFromGoogleSheets, getCouncils, createPeriod, getStatistics
} from '../controllers/tbm.controller';

const router = Router();

router.use(authenticate);
router.use(requireRole('TBM'));

// Quota
router.get('/lecturers/quota', getLecturersQuota);
router.get('/quota', getLecturersQuota); // Alias
router.post('/lecturers/quota/set', setQuota);
router.post('/quota', setQuota); // Alias
router.post('/lecturers/quota/approve', approveQuota);
router.patch('/approve-quota', approveQuota); // Alias

// Periods
router.post('/periods', createPeriod);

// Councils
router.get('/councils', getCouncils);
router.post('/councils', createCouncil);

// Assignments
router.post('/assign/reviewer', assignReviewer);
router.post('/assign-reviewer', assignReviewer); // Alias
router.post('/assign/council-members', assignCouncilMembers);
router.post('/assign-council-members', assignCouncilMembers); // Alias
router.post('/assign/student-to-council', assignStudentToCouncil);
router.post('/assign-student-to-council', assignStudentToCouncil); // Alias

// Stats
router.get('/students', getAllStudents);
router.get('/stats/scores', getScoreStats);
router.get('/stats/revisions', getRevisionStats);
router.patch('/update-final-status', updateFinalStatus);
router.get('/statistics', getStatistics);

// Import
router.post('/import/google-sheets', importFromGoogleSheets);

export default router;
