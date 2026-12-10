import type { PlannedItem } from "./import-plan";

/** 파일 가져오기 미리보기 (POST /api/assistant/import 응답) */
export interface ImportPreview {
  fileSha: string;
  fileName: string;
  kind: string;
  note: string | null;
  items: PlannedItem[];
  isDemo: boolean;
}
