import React, { useEffect, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  ClipboardPaste,
  Download,
  X,
  Plus,
  Trash2,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Sparkles,
  ChevronUp,
  ChevronDown,
  ListOrdered,
} from 'lucide-react';
import { useEmsData } from '../context/EmsDataContext';
import { extractNamesFromImageApi } from '../services/api';
import {
  downloadSampleExcelTemplate,
  extractNamesFromColumn,
  parseExcelFile,
  parsePastedNames,
  type ParsedExcelSheet,
} from '../utils/excel';

export function ExcelFilterPanel() {
  const { db, apiKey, model, setSettingsOpen, updateExcelFilter, showToast } = useEmsData();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLInputElement | null>(null);

  const excelFilter = db?.excelFilter || {
    enabled: false,
    fileName: '',
    columnName: '',
    names: [],
  };

  // Local editable mirror so user can edit any STT row smoothly like Excel
  const [draftNames, setDraftNames] = useState<string[]>(excelFilter.names);
  const [parsedSheet, setParsedSheet] = useState<ParsedExcelSheet | null>(null);
  const [selectedCol, setSelectedCol] = useState<number>(0);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [newName, setNewName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Image OCR states for reading names directly from an Excel/roster screenshot
  const [readingImages, setReadingImages] = useState(false);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [imageScanNote, setImageScanNote] = useState<string | null>(null);
  const [imageImportMode, setImageImportMode] = useState<'merge' | 'replace'>('merge');

  useEffect(() => {
    setDraftNames(excelFilter.names);
  }, [excelFilter.names]);

  useEffect(() => {
    return () => {
      imagePreviews.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [imagePreviews]);

  const saveConfig = async (next: typeof excelFilter) => {
    setSaving(true);
    try {
      await updateExcelFilter(next);
    } finally {
      setSaving(false);
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    setImageScanNote(null);
    try {
      const sheet = await parseExcelFile(file);
      setParsedSheet(sheet);
      setSelectedCol(sheet.detectedColumnIndex);
      const names = extractNamesFromColumn(sheet.rows, sheet.detectedColumnIndex, true);
      const colHeader = sheet.columns[sheet.detectedColumnIndex]?.header || 'Họ tên';
      await saveConfig({
        enabled: true,
        fileName: sheet.fileName,
        columnName: colHeader,
        names,
      });
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Không thể đọc tệp Excel.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleImageUploadForNames = async (filesInput: FileList | File[]) => {
    const images = Array.from(filesInput)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, 10);
    if (!images.length) {
      setParseError('Vui lòng chọn ảnh chụp bảng tên (JPG, PNG, WebP).');
      return;
    }

    setParseError(null);
    setImageScanNote(null);
    setImagePreviews(images.map((f) => URL.createObjectURL(f)));
    setReadingImages(true);

    try {
      const res = await extractNamesFromImageApi({
        files: images,
        apiKey,
        model,
      });

      if (!res.names.length) {
        setParseError('AI không tìm thấy tên nhân sự nào rõ ràng trên ảnh này. Hãy thử ảnh nét hơn.');
        return;
      }

      const nextNames =
        imageImportMode === 'replace'
          ? res.names
          : Array.from(new Set([...excelFilter.names, ...res.names]));

      setImageScanNote(
        `AI (${res.modelUsed}) đã đọc được ${res.names.length} tên theo đúng thứ tự STT!`
      );

      await saveConfig({
        enabled: true,
        fileName: images.length === 1 ? `Ảnh: ${images[0].name}` : `${images.length} ảnh danh sách tên`,
        columnName: 'Đọc từ ảnh AI',
        names: nextNames,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đọc tên từ ảnh.';
      setParseError(msg);
      if (msg.includes('API Key')) {
        setSettingsOpen(true);
      }
    } finally {
      setReadingImages(false);
      if (imageRef.current) imageRef.current.value = '';
    }
  };

  const handleSwitchColumn = async (colIdx: number) => {
    if (!parsedSheet) return;
    setSelectedCol(colIdx);
    const names = extractNamesFromColumn(parsedSheet.rows, colIdx, true);
    const colHeader = parsedSheet.columns[colIdx]?.header || `Cột ${colIdx + 1}`;
    await saveConfig({
      enabled: true,
      fileName: parsedSheet.fileName,
      columnName: colHeader,
      names,
    });
  };

  const handleApplyPaste = async () => {
    const pasted = parsePastedNames(pasteText);
    if (!pasted.length) {
      setParseError('Vui lòng dán ít nhất 1 tên nhân sự (mỗi dòng 1 tên).');
      return;
    }
    setParseError(null);
    const merged = Array.from(new Set([...excelFilter.names, ...pasted]));
    await saveConfig({
      enabled: true,
      fileName: excelFilter.fileName || 'Dán từ Excel',
      columnName: excelFilter.columnName || 'Họ tên',
      names: merged,
    });
    setPasteText('');
    setPasteMode(false);
  };

  const handleAddSingleName = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    const merged = Array.from(new Set([...excelFilter.names, clean]));
    await saveConfig({
      ...excelFilter,
      enabled: true,
      names: merged,
    });
    setNewName('');
  };

  const handleEditRowCommit = async (idx: number) => {
    const edited = (draftNames[idx] || '').trim();
    const original = excelFilter.names[idx] || '';
    if (edited === original) return;
    const next = [...excelFilter.names];
    if (!edited) {
      next.splice(idx, 1);
    } else {
      next[idx] = edited;
    }
    const deduped = Array.from(new Set(next));
    await saveConfig({
      ...excelFilter,
      enabled: deduped.length > 0 ? excelFilter.enabled : false,
      names: deduped,
    });
  };

  const handleMoveRow = async (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= excelFilter.names.length) return;
    const next = [...excelFilter.names];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    await saveConfig({
      ...excelFilter,
      names: next,
    });
  };

  const handleRemoveRow = async (idx: number) => {
    const next = excelFilter.names.filter((_, i) => i !== idx);
    await saveConfig({
      ...excelFilter,
      enabled: next.length > 0 ? excelFilter.enabled : false,
      names: next,
    });
  };

  const handleClearAll = async () => {
    setParsedSheet(null);
    setImagePreviews([]);
    setImageScanNote(null);
    await saveConfig({
      enabled: false,
      fileName: '',
      columnName: '',
      names: [],
    });
  };

  const handleToggleEnabled = async () => {
    if (!excelFilter.names.length && !excelFilter.enabled) {
      showToast('Hãy nạp file Excel, up ảnh đọc tên, hoặc nhập tên theo STT trước khi bật lọc.');
      return;
    }
    await saveConfig({
      ...excelFilter,
      enabled: !excelFilter.enabled,
    });
  };

  return (
    <div className="rounded-3xl bg-white border border-[#DCE6F5] shadow-xs overflow-hidden flex flex-col">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#EAF0FA] bg-gradient-to-r from-emerald-50/75 via-white to-teal-50/40 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20 shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[#0F1B33] truncate">
              Danh sách Excel theo STT
            </h3>
            <p className="text-[11px] text-[#64748B] truncate">
              AI tự đối chiếu &amp; xuất đúng thứ tự 1 → {draftNames.length || 'N'}
            </p>
          </div>
        </div>

        {/* Toggle Switch */}
        <button
          type="button"
          disabled={saving}
          onClick={handleToggleEnabled}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            excelFilter.enabled && excelFilter.names.length > 0 ? 'bg-emerald-600' : 'bg-slate-300'
          }`}
          title={excelFilter.enabled ? 'Đang BẬT lọc theo STT Excel' : 'Đang TẮT lọc Excel'}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              excelFilter.enabled && excelFilter.names.length > 0 ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Body */}
      <div className="p-4 sm:p-5 space-y-3.5 flex-1 flex flex-col">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={handleExcelUpload}
        />
        <input
          ref={imageRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => e.target.files?.length && handleImageUploadForNames(e.target.files)}
        />

        {/* 3 Import Buttons */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={readingImages}
            onClick={() => fileRef.current?.click()}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>File Excel</span>
          </button>

          <button
            type="button"
            disabled={readingImages}
            onClick={() => imageRef.current?.click()}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-50 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            title="Up ảnh chụp bảng Excel hoặc danh sách để AI đọc tên theo STT"
          >
            {readingImages ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Up ảnh đọc tên</span>
          </button>

          <button
            type="button"
            disabled={readingImages}
            onClick={() => setPasteMode((v) => !v)}
            className={`flex items-center justify-center gap-1.5 px-2.5 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
              pasteMode
                ? 'bg-[#EEF4FF] border-[#2563EB] text-[#1D4ED8]'
                : 'bg-[#F8FBFF] border-[#CBD8EC] text-[#1E293B] hover:border-[#2563EB]'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
            <span>Dán cột tên</span>
          </button>
        </div>

        {/* Image Dropzone Strip */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length && e.dataTransfer.files[0].type.startsWith('image/')) {
              handleImageUploadForNames(e.dataTransfer.files);
            }
          }}
          className="rounded-2xl border border-dashed border-[#BFD4F5] bg-[#F5F9FF] px-3.5 py-2.5 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1D4ED8]">
              <Sparkles className="w-3.5 h-3.5" />
              Kéo thả ảnh bảng Excel vào đây để AI đọc tên theo STT
            </span>
            <select
              value={imageImportMode}
              onChange={(e) => setImageImportMode(e.target.value as 'merge' | 'replace')}
              className="px-2 py-0.5 rounded-lg bg-white border border-[#CBD8EC] text-[10px] font-bold text-[#334155] outline-none"
            >
              <option value="merge">Gộp nối tiếp STT</option>
              <option value="replace">Thay mới từ STT 1</option>
            </select>
          </div>

          {readingImages && (
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1D4ED8] py-0.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              AI đang soi độ phân giải cao để đọc từng tên theo đúng thứ tự...
            </div>
          )}

          {imageScanNote && !readingImages && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{imageScanNote}</span>
            </div>
          )}

          {imagePreviews.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pt-0.5">
              {imagePreviews.map((url, idx) => (
                <img
                  key={url}
                  src={url}
                  alt={`Ảnh danh sách ${idx + 1}`}
                  className="h-11 w-18 rounded-lg object-cover border border-[#CBD8EC] shrink-0"
                />
              ))}
            </div>
          )}
        </div>

        {/* Column picker for multi-column Excel files */}
        {parsedSheet && parsedSheet.columns.length > 1 && (
          <div className="rounded-xl bg-[#F4F8FD] border border-[#DCE6F5] p-3 space-y-1.5">
            <label className="block text-[11px] font-bold text-[#475569]">
              Chọn cột chứa Họ tên trong "{parsedSheet.fileName}":
            </label>
            <select
              value={selectedCol}
              onChange={(e) => handleSwitchColumn(Number(e.target.value))}
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#CBD8EC] text-xs font-semibold text-[#0F1B33] outline-none"
            >
              {parsedSheet.columns.map((c) => (
                <option key={c.index} value={c.index}>
                  {c.header} {c.sample ? `(VD: ${c.sample})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Paste Area */}
        {pasteMode && (
          <div className="space-y-2 rounded-2xl bg-[#F8FBFF] border border-[#C8DCFF] p-3.5">
            <p className="text-[11px] font-bold text-[#1D4ED8]">
              Copy cột tên trong Excel / Google Sheets rồi dán (Ctrl+V) — tự đánh số STT 1, 2, 3...:
            </p>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'Phuoc Cubin\nPonie Sweetie\nPhuc Gucci'}
              className="w-full px-3 py-2 rounded-xl border border-[#CBD8EC] bg-white text-xs font-medium outline-none focus:border-[#2563EB]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteMode(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#64748B] hover:bg-slate-100 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={handleApplyPaste}
                className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-bold hover:bg-[#1D4ED8] cursor-pointer"
              >
                Áp dụng vào bảng STT
              </button>
            </div>
          </div>
        )}

        {parseError && (
          <p className="text-xs text-rose-600 font-semibold bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
            {parseError}
          </p>
        )}

        {/* Excel-Style Numbered STT Table (1, 2, 3...) */}
        <div className="flex-1 rounded-2xl border border-[#D8E4F3] bg-white overflow-hidden flex flex-col">
          {/* Table Top Bar */}
          <div className="px-3.5 py-2.5 bg-[#F1F6FC] border-b border-[#DCE6F5] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F1B33]">
              <ListOrdered className="w-3.5 h-3.5 text-emerald-600" />
              Bảng tên theo STT ({excelFilter.names.length} dòng)
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={downloadSampleExcelTemplate}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
              >
                <Download className="w-3 h-3" /> Mẫu .xlsx
              </button>
              {excelFilter.names.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> Xóa hết
                </button>
              )}
            </div>
          </div>

          {/* Excel Grid Header */}
          <div className="grid grid-cols-[46px_1fr_72px] bg-[#F8FBFF] border-b border-[#E5EDF8] text-[11px] font-extrabold text-[#5E7290]">
            <div className="px-2 py-1.5 text-center border-r border-[#E5EDF8]">STT</div>
            <div className="px-3 py-1.5 border-r border-[#E5EDF8]">Họ tên (bấm để sửa trực tiếp)</div>
            <div className="px-2 py-1.5 text-center">Sắp xếp</div>
          </div>

          {/* Scrollable Numbered Rows */}
          <div className="max-h-60 overflow-y-auto divide-y divide-[#EDF2FA] flex-1">
            {draftNames.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-[#64748B]">
                Chưa có dòng nào. Hãy nhập tên ở ô <strong>STT 1</strong> bên dưới, hoặc bấm{' '}
                <strong>File Excel</strong> / <strong>Up ảnh đọc tên</strong>.
              </div>
            ) : (
              draftNames.map((name, idx) => (
                <div
                  key={`${idx}-${excelFilter.names[idx] || ''}`}
                  className={`grid grid-cols-[46px_1fr_72px] items-center transition ${
                    excelFilter.enabled ? 'hover:bg-emerald-50/40' : 'bg-slate-50/60 opacity-65'
                  }`}
                >
                  <div className="px-2 py-1.5 text-center text-xs font-extrabold text-emerald-700 bg-[#F4F8FD] border-r border-[#EDF2FA] tabular-nums select-none">
                    {idx + 1}
                  </div>
                  <div className="border-r border-[#EDF2FA]">
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftNames((prev) => prev.map((x, i) => (i === idx ? val : x)));
                      }}
                      onBlur={() => handleEditRowCommit(idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-full px-3 py-1.5 text-xs font-semibold text-[#0F1B33] bg-transparent focus:bg-[#EEF4FF] outline-none"
                    />
                  </div>
                  <div className="px-1 py-1 flex items-center justify-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveRow(idx, -1)}
                      className="p-1 rounded text-[#64748B] hover:text-[#1D4ED8] hover:bg-[#EEF4FF] disabled:opacity-25 cursor-pointer"
                      title="Đưa lên trên"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draftNames.length - 1}
                      onClick={() => handleMoveRow(idx, 1)}
                      className="p-1 rounded text-[#64748B] hover:text-[#1D4ED8] hover:bg-[#EEF4FF] disabled:opacity-25 cursor-pointer"
                      title="Đưa xuống dưới"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(idx)}
                      className="p-1 rounded text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Xóa dòng này"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Inline Next STT Input Row (just like adding next Excel row!) */}
          <form
            onSubmit={handleAddSingleName}
            className="grid grid-cols-[46px_1fr_72px] items-center border-t border-[#DCE6F5] bg-[#F7FAFF]"
          >
            <div className="px-2 py-2 text-center text-xs font-extrabold text-[#1D4ED8] border-r border-[#DCE6F5] tabular-nums">
              {excelFilter.names.length + 1}
            </div>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={`Điền tên STT ${excelFilter.names.length + 1} rồi nhấn Enter...`}
              className="px-3 py-2 text-xs font-medium text-[#0F1B33] bg-transparent outline-none border-r border-[#DCE6F5]"
            />
            <button
              type="submit"
              className="h-full flex items-center justify-center gap-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50 transition cursor-pointer"
              title="Thêm vào dòng STT mới"
            >
              <Plus className="w-3.5 h-3.5" /> Thêm
            </button>
          </form>
        </div>

        {/* Footer Status */}
        <div className="flex items-center justify-between text-[11px] px-1">
          <span
            className={`inline-flex items-center gap-1 font-bold ${
              excelFilter.enabled && excelFilter.names.length > 0
                ? 'text-emerald-700'
                : 'text-[#64748B]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {excelFilter.enabled && excelFilter.names.length > 0
              ? `Đang BẬT: Xuất đúng thứ tự STT 1 → ${excelFilter.names.length}`
              : 'Đang TẮT lọc: AI sẽ lấy toàn bộ tên thấy trên video'}
          </span>
        </div>
      </div>
    </div>
  );
}
