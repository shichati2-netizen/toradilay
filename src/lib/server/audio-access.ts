import { matchStudentFolder, scrapeFolder } from "./drive";
import { searchLocalFolder } from "./drives";
import { isAudioAccessAllowed } from "./settings";
import type { StoredConfig } from "@/lib/types";

export const audioAccessDeniedMessage = "אין לחשבון זה גישה לתמלול קולי בעמדה.";

export async function canOpenAudioFile(studentId: string, fileId: string, config: StoredConfig): Promise<boolean> {
  if (!isAudioAccessAllowed(studentId, config)) return false;
  if (!config.transcriptionAudioAccessRestricted) return true;

  if (!config.localSearchEnabled) {
    const root = await scrapeFolder(config.rootFolderId);
    const folder = matchStudentFolder(root.folders, studentId);
    if (folder) {
      const contents = await scrapeFolder(folder.id);
      return contents.files.some((file) => file.id === fileId);
    }
  }
  const local = await searchLocalFolder(studentId, config);
  return local?.files.some((file) => file.id === fileId) ?? false;
}
