use serde::Serialize;
use std::ptr::copy_nonoverlapping;
use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber,
    IsClipboardFormatAvailable, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

const CF_UNICODETEXT: u32 = 13;
const MAX_CLIPBOARD_STACK: usize = 7;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardItem {
    pub id: u64,
    pub text: String,
    pub copied_at_ms: i64,
}

pub struct ClipboardStore {
    stack: Vec<ClipboardItem>,
    last_seq: u32,
    next_id: u64,
}

impl ClipboardStore {
    pub fn new() -> Self {
        let mut store = Self {
            stack: Vec::new(),
            last_seq: 0,
            next_id: 1,
        };
        // Capture initial clipboard text if present on startup
        store.poll();
        store
    }

    pub fn items(&self) -> Vec<ClipboardItem> {
        self.stack.clone()
    }

    pub fn poll(&mut self) -> bool {
        let seq = unsafe { GetClipboardSequenceNumber() };
        if seq != 0 && seq == self.last_seq {
            return false;
        }
        self.last_seq = seq;

        if let Some(text) = read_clipboard_text() {
            let trimmed = text.trim();
            if trimmed.is_empty() {
                return false;
            }
            // If identical text is already at the top of the stack, skip
            if self.stack.first().map(|i| i.text == text).unwrap_or(false) {
                return false;
            }
            self.push_text(text);
            return true;
        }
        false
    }

    fn push_text(&mut self, text: String) {
        // Deduplicate so re-copied text moves cleanly to the top of the stack
        self.stack.retain(|item| item.text != text);
        let item = ClipboardItem {
            id: self.next_id,
            text,
            copied_at_ms: chrono::Utc::now().timestamp_millis(),
        };
        self.next_id += 1;
        self.stack.insert(0, item);
        if self.stack.len() > MAX_CLIPBOARD_STACK {
            self.stack.truncate(MAX_CLIPBOARD_STACK);
        }
    }

    pub fn copy_item(&mut self, id: u64) -> bool {
        if let Some(pos) = self.stack.iter().position(|i| i.id == id) {
            let text = self.stack[pos].text.clone();
            if write_clipboard_text(&text) {
                self.last_seq = unsafe { GetClipboardSequenceNumber() };
                let mut item = self.stack.remove(pos);
                item.copied_at_ms = chrono::Utc::now().timestamp_millis();
                self.stack.insert(0, item);
                return true;
            }
        }
        false
    }

    pub fn delete_item(&mut self, id: u64) {
        self.stack.retain(|i| i.id != id);
    }

    pub fn clear(&mut self) {
        self.stack.clear();
    }
}

fn read_clipboard_text() -> Option<String> {
    unsafe {
        if IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
            return None;
        }
        if OpenClipboard(None).is_err() {
            return None;
        }

        let result = (|| {
            let handle = GetClipboardData(CF_UNICODETEXT).ok()?;
            let hglobal = HGLOBAL(handle.0);
            let ptr = GlobalLock(hglobal) as *const u16;
            if ptr.is_null() {
                return None;
            }

            let mut len = 0usize;
            while len < 32_768 && *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let text = String::from_utf16_lossy(slice);
            let _ = GlobalUnlock(hglobal);
            Some(text)
        })();

        let _ = CloseClipboard();
        result
    }
}

fn write_clipboard_text(text: &str) -> bool {
    let mut utf16: Vec<u16> = text.encode_utf16().collect();
    utf16.push(0);
    let byte_len = utf16.len() * std::mem::size_of::<u16>();

    unsafe {
        let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, byte_len) else {
            return false;
        };
        let ptr = GlobalLock(hmem) as *mut u16;
        if ptr.is_null() {
            let _ = GlobalFree(hmem);
            return false;
        }
        copy_nonoverlapping(utf16.as_ptr(), ptr, utf16.len());
        let _ = GlobalUnlock(hmem);

        if OpenClipboard(None).is_err() {
            let _ = GlobalFree(hmem);
            return false;
        }

        let _ = EmptyClipboard();
        let set_ok = SetClipboardData(CF_UNICODETEXT, HANDLE(hmem.0)).is_ok();
        let _ = CloseClipboard();

        if !set_ok {
            let _ = GlobalFree(hmem);
            return false;
        }
        true
    }
}
