import { Router } from 'express';
import { authenticate, requireRole } from '../middlewares/auth.middleware';
import { upload } from '../middlewares/upload.middleware';
import {
  getGuidanceStudents, getRegistrationDetail, approveGuidance, updateTopicName, uploadTurnitin, submitRevisionApproval,
  getGradingList, getRubricTemplate, submitScore,
  getCouncilStudents, getStudentScores, createOrUpdateMinutes, approveRevision, finishDefense,
  getSuggestedTopics, createSuggestedTopic, deleteSuggestedTopic,
} from '../controllers/lecturer.controller';

const router = Router();

router.use(authenticate);
router.use(requireRole('Lecturer', 'TBM'));

// Guidance
router.get('/guidance/students', getGuidanceStudents);
router.get('/guidance/registration/:id', getRegistrationDetail);
router.patch('/guidance/approve', approveGuidance);
router.patch('/guidance/update-topic', updateTopicName);
router.post('/guidance/turnitin', upload.single('turnitinFile'), uploadTurnitin);
router.post('/guidance/revision-status', submitRevisionApproval);

// Grading
router.get('/grading/list', getGradingList);
router.get('/grading/rubric-template', getRubricTemplate);
router.post('/grading/submit', submitScore);

// Council
router.get('/council/students', getCouncilStudents);
router.get('/council/scores/:studentId/:registrationId', getStudentScores);
router.post('/council/minutes', upload.single('minutesFile'), createOrUpdateMinutes);
router.post('/council/finish-defense', finishDefense);
router.patch('/council/revision-approve', approveRevision);

// Suggested Topics
router.get('/topics', getSuggestedTopics);
router.post('/topics', createSuggestedTopic);
router.delete('/topics/:id', deleteSuggestedTopic);

export default router;
