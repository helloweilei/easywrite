import { z } from 'zod'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipc-channels'
import {
  createLibraryNoteSchema,
  exportLibraryNotesSchema,
  importLibraryFilesSchema,
  libraryFolderIdSchema,
  libraryNoteIdSchema,
  listLibraryNotesSchema,
  moveLibraryNoteSchema,
  saveLibraryExportFileSchema,
  saveLibraryFolderSchema,
  saveLibraryImageSchema,
  saveLibraryNoteSchema,
  setLibraryNotePinnedSchema
} from '@shared/library'
import * as libraryRepo from '../db/library.repo'
import {
  exportLibraryNotes,
  importLibraryNotes,
  saveLibraryExportFile
} from '../services/library'
import { saveLibraryImage } from '../services/library-assets'
import { broadcast } from '../utils/events'
import { handle } from './shared'

/** 资料库数据变更后广播，让 Agent 面板等订阅方刷新 @ 引用候选 */
function notifyLibraryChanged<T>(result: T): T {
  broadcast(IPC_EVENTS.libraryChanged, null)
  return result
}

/** 资料库 IPC：文件夹与笔记增删改查、回收站、导入导出 */
export function registerLibraryHandlers(): void {
  handle(IPC_CHANNELS.library.listFolders, z.undefined(), () => libraryRepo.listFolders())
  handle(IPC_CHANNELS.library.saveFolder, saveLibraryFolderSchema, (input) =>
    notifyLibraryChanged(libraryRepo.saveFolder(input))
  )
  handle(IPC_CHANNELS.library.deleteFolder, libraryFolderIdSchema, (id) => {
    libraryRepo.deleteFolder(id)
    notifyLibraryChanged(null)
  })
  handle(IPC_CHANNELS.library.listNotes, listLibraryNotesSchema, (input) =>
    libraryRepo.listNotes(input)
  )
  handle(IPC_CHANNELS.library.getNote, libraryNoteIdSchema, (id) => libraryRepo.getNote(id))
  handle(IPC_CHANNELS.library.createNote, createLibraryNoteSchema, (input) =>
    notifyLibraryChanged(libraryRepo.createNote(input))
  )
  handle(IPC_CHANNELS.library.saveNote, saveLibraryNoteSchema, (input) =>
    notifyLibraryChanged(libraryRepo.saveNote(input))
  )
  handle(IPC_CHANNELS.library.discardEmptyNote, libraryNoteIdSchema, (id) => {
    libraryRepo.discardEmptyNote(id)
    notifyLibraryChanged(null)
  })
  handle(IPC_CHANNELS.library.trashNote, libraryNoteIdSchema, (id) => {
    libraryRepo.trashNote(id)
    notifyLibraryChanged(null)
  })
  handle(IPC_CHANNELS.library.restoreNote, libraryNoteIdSchema, (id) => {
    libraryRepo.restoreNote(id)
    notifyLibraryChanged(null)
  })
  handle(IPC_CHANNELS.library.purgeNote, libraryNoteIdSchema, (id) => {
    libraryRepo.purgeNote(id)
    notifyLibraryChanged(null)
  })
  handle(IPC_CHANNELS.library.clearTrash, z.undefined(), () =>
    notifyLibraryChanged(libraryRepo.clearTrash())
  )
  handle(IPC_CHANNELS.library.setNotePinned, setLibraryNotePinnedSchema, (input) =>
    notifyLibraryChanged(libraryRepo.setNotePinned(input))
  )
  handle(IPC_CHANNELS.library.moveNote, moveLibraryNoteSchema, (input) =>
    notifyLibraryChanged(libraryRepo.moveNote(input))
  )
  handle(IPC_CHANNELS.library.importFiles, importLibraryFilesSchema, async ({ folderId }) => {
    const count = await importLibraryNotes(folderId)
    if (count) notifyLibraryChanged(null)
    return count
  })
  handle(IPC_CHANNELS.library.saveExportFile, saveLibraryExportFileSchema, (input) =>
    saveLibraryExportFile(input)
  )
  handle(IPC_CHANNELS.library.exportNotes, exportLibraryNotesSchema, ({ noteIds }) =>
    exportLibraryNotes(noteIds)
  )
  handle(IPC_CHANNELS.library.saveImage, saveLibraryImageSchema, ({ dataUrl }) =>
    saveLibraryImage(dataUrl)
  )
}
