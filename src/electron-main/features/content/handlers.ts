import type { Handlers } from "../../ipc/public";
import type { contract } from "../../../shared/contracts/content/contract";
export type ContentHandlers = Handlers<typeof contract>;
export function createHandlers(store: ContentHandlers): ContentHandlers {
  return {
    readWorkspace: store.readWorkspace,
    createProject: store.createProject,
    renameProject: store.renameProject,
    archiveProject: store.archiveProject,
    restoreProject: store.restoreProject,
    saveBrand: store.saveBrand,
    adoptBrand: store.adoptBrand,
    saveSource: store.saveSource,
    restoreSource: store.restoreSource,
    linkSource: store.linkSource,
    saveBrief: store.saveBrief,
    createPiece: store.createPiece,
    savePiece: store.savePiece,
    restorePiece: store.restorePiece,
    saveReview: store.saveReview,
    approvePiece: store.approvePiece,
    getDelivery: store.getDelivery,
    copyDelivery: store.copyDelivery,
    exportDelivery: store.exportDelivery,
    recordDelivery: store.recordDelivery,
    recordPublication: store.recordPublication,
    saveLearning: store.saveLearning,
    startAssistance: store.startAssistance,
    stopAssistance: store.stopAssistance,
    retryAssistance: store.retryAssistance,
    applyProposal: store.applyProposal,
    dismissProposal: store.dismissProposal,
    getAccount: store.getAccount,
    signIn: store.signIn,
    signUp: store.signUp,
    signOut: store.signOut,
    recoverAccount: store.recoverAccount,
  };
}
