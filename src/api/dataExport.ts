import client from '@/api/client';

/** «تصدير بياناتي»: the teacher's own data as an Excel workbook (an older server: CSV, or a ZIP of them). */
export type ExportDataset = 'students' | 'groups' | 'attendance' | 'bills' | 'expenses' | 'all';

/** A 10-minute signed link to one file, and its name. Teacher only. */
export async function getDataExportUrl(dataset: ExportDataset): Promise<{ url: string; filename: string }> {
  const { data } = await client.get('/teacher/data-export/url', { params: { dataset, format: 'xlsx' } });
  return data.data as { url: string; filename: string };
}
