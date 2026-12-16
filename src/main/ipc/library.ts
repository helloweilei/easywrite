import { z } from 'zod'
import { IPC_CHANNELS } from '@shared/ipc-channels'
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
import { handle } from './shared'

/** 资料库 IPC：文件夹与笔记增删改查、回收站、导入导出 */
export function registerLibraryHandlers(): void {
  handle(IPC_CHANNELS.library.listFolders, z.undefined(), () => libraryRepo.listFolders())
  handle(IPC_CHANNELS.library.saveFolder, saveLibraryFolderSchema, (input) =>
    libraryRepo.saveFolder(input)
  )
  handle(IPC_CHANNELS.library.deleteFolder, libraryFolderIdSchema, (id) =>
    libraryRepo.deleteFolder(id)
  )
  handle(IPC_CHANNELS.library.listNotes, listLibraryNotesSchema, (input) =>
    libraryRepo.listNotes(input)
  )
  handle(IPC_CHANNELS.library.getNote, libraryNoteIdSchema, (id) => libraryRepo.getNote(id))
  handle(IPC_CHANNELS.library.createNote, createLibraryNoteSchema, (input) =>
    libraryRepo.createNote(input)
  )
  handle(IPC_CHANNELS.library.saveNote, saveLibraryNoteSchema, (input) =>
    libraryRepo.saveNote(input)
  )
  handle(IPC_CHANNELS.library.discardEmptyNote, libraryNoteIdSchema, (id) =>
    libraryRepo.discardEmptyNote(id)
  )
  handle(IPC_CHANNELS.library.trashNote, libraryNoteIdSchema, (id) => libraryRepo.trashNote(id))
  handle(IPC_CHANNELS.library.restoreNote, libraryNoteIdSchema, (id) => libraryRepo.restoreNote(id))
  handle(IPC_CHANNELS.library.purgeNote, libraryNoteIdSchema, (id) => libraryRepo.purgeNote(id))
  handle(IPC_CHANNELS.library.clearTrash, z.undefined(), () => libraryRepo.clearTrash())
  handle(IPC_CHANNELS.library.setNotePinned, setLibraryNotePinnedSchema, (input) =>
    libraryRepo.setNotePinned(input)
  )
  handle(IPC_CHANNELS.library.moveNote, moveLibraryNoteSchema, (input) =>
    libraryRepo.moveNote(input)
  )
  handle(IPC_CHANNELS.library.importFiles, importLibraryFilesSchema, ({ folderId }) =>
    importLibraryNotes(folderId)
  )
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
