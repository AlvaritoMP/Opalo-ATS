import { supabase } from './supabase';
import type { WorkControlEvidence } from './workControl';

const BUCKET = 'app-files';
const MAX_BYTES = 8 * 1024 * 1024;

function extensionFor(file: File): string {
    const fromName = file.name.split('.').pop()?.toLowerCase() || '';
    if (/^[a-z0-9]{2,5}$/.test(fromName)) return fromName === 'jpeg' ? 'jpg' : fromName;
    if (file.type === 'image/jpeg') return 'jpg';
    if (file.type === 'image/png') return 'png';
    if (file.type === 'image/webp') return 'webp';
    if (file.type === 'image/gif') return 'gif';
    if (file.type === 'application/pdf') return 'pdf';
    return 'bin';
}

export function filesFromClipboard(data: DataTransfer | null): File[] {
    if (!data) return [];
    const files: File[] = [];
    if (data.files?.length) {
        files.push(...Array.from(data.files));
    }
    if (data.items) {
        for (const item of Array.from(data.items)) {
            if (item.kind !== 'file') continue;
            const file = item.getAsFile();
            if (file && !files.some(existing => existing.name === file.name && existing.size === file.size)) {
                files.push(file);
            }
        }
    }
    return files;
}

export function parseClipboardGrid(text: string): string[][] {
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalized.split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines.map(line => line.split('\t'));
}

export async function uploadWorkControlFile(file: File, userId: string): Promise<WorkControlEvidence> {
    if (file.size > MAX_BYTES) {
        throw new Error(`"${file.name}" supera 8 MB.`);
    }
    const path = `work-control/${userId}/${crypto.randomUUID()}.${extensionFor(file)}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
        contentType: file.type || 'application/octet-stream',
        cacheControl: '31536000',
        upsert: false,
    });
    if (error) {
        throw new Error(error.message || 'No se pudo guardar el archivo de sustento.');
    }
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
    if (!data.publicUrl) throw new Error('No se obtuvo el enlace del archivo.');
    return {
        id: crypto.randomUUID(),
        name: file.name || 'sustento',
        mime: file.type || 'application/octet-stream',
        url: data.publicUrl,
        uploadedAt: new Date().toISOString(),
    };
}
