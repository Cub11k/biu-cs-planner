export { createWorkspace, workspaceStatus } from "./setup.ts";
export { importCatalog, importCrawl, previewCatalog, previewCrawl, type ImportPreview, type ImportResult } from "./catalog.ts";
// Requirements Files in the Workspace, and the student's Cohort and Programs (#287).
export {
  importRequirementsFile,
  listRequirementsFiles,
  loadRequirementsFiles,
  type ListedRequirements,
  type LoadedRequirements,
  type RequirementsImportResult,
  type RequirementsListing,
} from "./requirements.ts";
// What a Data Index lists that the Workspace does not have (#537).
export { dataUpdates, type DataUpdate } from "./dataUpdates.ts";
// Progress, Pins and ticked Manual Requirements (#288).
export {
  nameTickCoursesOf,
  pinCourseTo,
  readProgress,
  tickManualRequirement,
  unpinCourseFrom,
  untickManualRequirement,
  type PinCandidates,
  type ProgramPin,
  type ProgramProgress,
  type ProgramTickCourses,
  type ProgressEditOptions,
  type ProgressReadOptions,
  type ProgressResult,
  type ProgressView,
  type ProgressWarningAbout,
} from "./progress.ts";
export type { ProgramNames } from "./names.ts";
// The Plan: the student's Attempts, adding, changing, moving and removing them (#290), with the
// Plan checks (#291), and New Plan from Suggested Layout (#293).
export {
  addAttemptTo,
  moveAttemptTo,
  planFromSuggestedLayout,
  readPlan,
  removeAttemptFrom,
  updateAttemptOf,
  type LayoutResult,
  type LayoutUnavailable,
  type PlanEditOptions,
  type PlanReadOptions,
  type PlanResult,
  type PlanView,
} from "./plan.ts";
// The Course names and credits the Plan screen's cards draw (#292).
export { readCourses, type CourseFacts, type CoursesOptions, type CoursesView } from "./courses.ts";
// What the student's Programs say of one Course (#563).
export {
  readCourse,
  type CourseInProgram,
  type CoursePrerequisite,
  type CourseResult,
  type CourseView,
} from "./courses.ts";
export {
  chooseCohort,
  choosePrograms,
  programsWarnings,
  readPrograms,
  type ProgramsOptions,
  type ProgramsResult,
  type ProgramsView,
  type ProgramsWarning,
} from "./programs.ts";
export {
  getOffering,
  listCatalogs,
  listOfferings,
  type CatalogRefused,
  type CatalogsListing,
  type ListResult,
  type OfferingResult,
  type QueryWarning,
} from "./queries.ts";
export {
  editStateFile,
  readStateFile,
  restoring,
  snapshotOf,
  type EditHistory,
  type EditOptions,
  type EditOutcome,
  type EditRefusal,
  type StateEdit,
  type StateEditing,
  type StateFileLoad,
  type StateSnapshot,
} from "./edit.ts";
// `choosing` is the pure edit and stays off the package surface: nothing outside `app` applies it,
// and `./settings.ts` is where its own tests and `./edit.test.ts` import it from.
export {
  readSettings,
  setSettings,
  type SettingsChange,
  type SettingsOptions,
  type SettingsResult,
} from "./settings.ts";
// The exam period of one Variant, at the student's own spacing threshold (#164).
export { readExams, type ExamsResult } from "./exams.ts";
// The snapshots in `.backups/`: listing them, and putting one back (#67). Taking one is not
// here — the guarded save does it beneath the port, so `editStateFile` stays the only writer.
export {
  listBackups,
  restoreBackup,
  RESTORE_LABEL,
  type BackupSnapshot,
  type BackupsResult,
  type RestoreRefusal,
  type RestoreResult,
} from "./backups.ts";
export {
  DEFAULT_STATE_FILE,
  pickGroup,
  readTimetable,
  removeGroupPick,
  takeNewTimes,
  type PickOptions,
  type TimetableRef,
  type TimetableResult,
  type TimetableView,
  type VariantTab,
} from "./picks.ts";
// The Variant tabs (#281): each a `core` edit plus a label through `editStateFile`.
export {
  addVariant,
  duplicateVariantAs,
  makeVariantPrimary,
  removeVariant,
  renameVariantAs,
  type VariantNaming,
} from "./variants.ts";
// The Generator (#444): the ranked candidates of a Tray, a new Variant made of one, and one filled in (#583).
export {
  fillVariantWith,
  generateVariantOf,
  readCandidates,
  type CandidatesResult,
  type GenerateVariantResult,
  type OtherSemester,
  type ServedCandidate,
  type Suggest,
} from "./generator.ts";
// The Tray (#283): adding a Course to a Variant's Tray and removing one, with its Picks.
export { addCourseToTray, removeCourseFromTray } from "./tray.ts";
// Plan Diffs: "apply to Plan" for one of them (#295).
export {
  APPLY_PLAN_DIFF_LABEL,
  applyPlanDiffTo,
  type ActionableKind,
  type ApplyPlanDiffResult,
  type PlanDiffOptions,
} from "./planDiffs.ts";
// Marking the Variant a student registered with, with "apply all" (#297).
export {
  markVariantRegistered,
  readRegistration,
  REGISTRATION_LABEL,
  unmarkVariantRegistered,
  type RegistrationResult,
} from "./registration.ts";
// Blocked Times (#282): add, replace, remove, and copy to another Semester.
export {
  addBlockedTimeTo,
  copyBlockedTimesTo,
  removeBlockedTimeAt,
  replaceBlockedTimeAt,
} from "./blockedTimes.ts";
export {
  watchWorkspace,
  DEFAULT_SETTLE_MS,
  type Schedule,
  type WorkspaceChanges,
  type WorkspaceChangesOptions,
} from "./changes.ts";
export {
  BACKUP_KEEP_DAYS,
  BACKUP_KEEP_SAVES,
  backupDay,
  backupsToPrune,
  isStateFileRevision,
  BackupRefusedError,
  NotAWorkspaceError,
  requireBackupRef,
  requireCatalogRef,
  requireRequirementsFileName,
  requireStateFileName,
  requireWholeFileRef,
  StateFileChangedError,
  statusOf,
  WORKSPACE_LAYOUT,
  WorkspaceRefusedError,
  type BackupRef,
  type CatalogRef,
  type RequirementsFileRef,
  type StateFileContents,
  type StateFileRef,
  type WholeFileRef,
  type Workspace,
  type WorkspaceChanged,
  type WorkspaceFolder,
  type WorkspaceRef,
  type WorkspaceRefusal,
  type WorkspaceRefusalReason,
  type WorkspaceRefusalSubject,
  type WorkspaceStatus,
  type WorkspaceWatcher,
} from "./workspace.ts";
// `memoryWorkspace` is a test double and stays off the package surface: tests import it
// from ./workspace.memory.ts directly.
// The rule for a file's name is `core`'s, so that `tools/data-index` holds a file to it too (#537).
export { isRequirementsFileName, isStateFileName } from "@biu-cs-planner/core";
