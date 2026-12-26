use serde::Serialize;
use std::collections::HashMap;
use std::time::Instant;
use sysinfo::{Disks, Networks, System};
use windows::core::w;
use windows::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
    PdhOpenQueryW, PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA, PDH_FMT_COUNTERVALUE_ITEM_W,
    PDH_FMT_DOUBLE,
};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

const PDH_MORE_DATA_STATUS: u32 = 0x800007D2;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub cpu_percent: f32,
    pub ram_percent: f32,
    pub ram_used_gb: f32,
    pub ram_total_gb: f32,
    pub storage_percent: f32,
    pub gpu_percent: f32,
    pub network_mbps: f32,
    pub battery_percent: Option<u8>,
    pub is_charging: bool,
}

struct PdhGpuMonitor {
    query: isize,
    counter: isize,
}

impl PdhGpuMonitor {
    fn new() -> Option<Self> {
        unsafe {
            let mut query: isize = 0;
            if PdhOpenQueryW(None, 0, &mut query) != 0 {
                return None;
            }
            let mut counter: isize = 0;
            let status = PdhAddEnglishCounterW(
                query,
                w!("\\GPU Engine(*)\\Utilization Percentage"),
                0,
                &mut counter,
            );
            if status != 0 {
                let _ = PdhCloseQuery(query);
                return None;
            }
            let _ = PdhCollectQueryData(query);
            Some(Self { query, counter })
        }
    }

    fn sample(&self) -> f32 {
        unsafe {
            if PdhCollectQueryData(self.query) != 0 {
                return 0.0;
            }

            let mut buf_size: u32 = 0;
            let mut item_count: u32 = 0;
            let first = PdhGetFormattedCounterArrayW(
                self.counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                None,
            );

            if first != PDH_MORE_DATA_STATUS && first != 0 {
                return 0.0;
            }
            if buf_size == 0 || item_count == 0 {
                return 0.0;
            }

            let item_size = std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>();
            let cap = (buf_size as usize + item_size - 1) / item_size;
            let mut buffer: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> = vec![std::mem::zeroed(); cap];

            let second = PdhGetFormattedCounterArrayW(
                self.counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                Some(buffer.as_mut_ptr()),
            );
            if second != 0 {
                return 0.0;
            }

            let count = (item_count as usize).min(buffer.len());
            let mut engine_totals: HashMap<String, f64> = HashMap::new();

            for item in &buffer[..count] {
                let cstatus = item.FmtValue.CStatus;
                if cstatus != PDH_CSTATUS_VALID_DATA && cstatus != PDH_CSTATUS_NEW_DATA {
                    continue;
                }
                let val = item.FmtValue.Anonymous.doubleValue;
                if !val.is_finite() || val <= 0.0 {
                    continue;
                }

                let name = if !item.szName.0.is_null() {
                    item.szName.to_string().unwrap_or_default()
                } else {
                    String::new()
                };

                let engine_key = if let Some(idx) = name.find("luid_") {
                    name[idx..].to_string()
                } else {
                    "default".to_string()
                };

                *engine_totals.entry(engine_key).or_insert(0.0) += val;
            }

            let peak_engine = engine_totals.values().copied().fold(0.0f64, f64::max);
            (peak_engine.clamp(0.0, 100.0)) as f32
        }
    }
}

impl Drop for PdhGpuMonitor {
    fn drop(&mut self) {
        unsafe {
            let _ = PdhCloseQuery(self.query);
        }
    }
}

pub struct StatsCollector {
    sys: System,
    disks: Disks,
    networks: Networks,
    last_net_sample: Instant,
    gpu: Option<PdhGpuMonitor>,
}

impl StatsCollector {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        let disks = Disks::new_with_refreshed_list();
        let networks = Networks::new_with_refreshed_list();
        let gpu = PdhGpuMonitor::new();
        Self {
            sys,
            disks,
            networks,
            last_net_sample: Instant::now(),
            gpu,
        }
    }

    pub fn collect(&mut self) -> SystemStats {
        self.sys.refresh_cpu_usage();
        self.sys.refresh_memory();
        self.disks.refresh();
        self.networks.refresh();

        let now = Instant::now();
        let dt_secs = now
            .duration_since(self.last_net_sample)
            .as_secs_f64()
            .max(0.05);
        self.last_net_sample = now;

        let cpu_percent = self.sys.global_cpu_usage();
        let total_mem = self.sys.total_memory() as f32;
        let used_mem = self.sys.used_memory() as f32;
        let ram_percent = if total_mem > 0.0 {
            (used_mem / total_mem) * 100.0
        } else {
            0.0
        };

        let mut total_disk: u64 = 0;
        let mut used_disk: u64 = 0;
        for d in self.disks.list() {
            if !d.is_removable() && d.total_space() > 0 {
                total_disk += d.total_space();
                used_disk += d.total_space().saturating_sub(d.available_space());
            }
        }
        if total_disk == 0 {
            for d in self.disks.list() {
                if d.total_space() > 0 {
                    total_disk += d.total_space();
                    used_disk += d.total_space().saturating_sub(d.available_space());
                }
            }
        }
        let storage_percent = if total_disk > 0 {
            ((used_disk as f64 / total_disk as f64) * 100.0).clamp(0.0, 100.0) as f32
        } else {
            0.0
        };

        let net_bytes: u64 = self
            .networks
            .iter()
            .map(|(_, data)| data.received().saturating_add(data.transmitted()))
            .sum();
        let network_mbps = ((net_bytes as f64 * 8.0) / (dt_secs * 1_000_000.0)).max(0.0) as f32;

        let gpu_percent = self.gpu.as_ref().map(|g| g.sample()).unwrap_or(0.0);

        let mut power = SYSTEM_POWER_STATUS::default();
        let (battery_percent, is_charging) = unsafe {
            if GetSystemPowerStatus(&mut power).is_ok() && power.BatteryLifePercent <= 100 {
                let charging = power.ACLineStatus == 1 || (power.BatteryFlag & 8) != 0;
                (Some(power.BatteryLifePercent), charging)
            } else {
                (None, false)
            }
        };

        SystemStats {
            cpu_percent,
            ram_percent,
            ram_used_gb: used_mem / 1024.0 / 1024.0 / 1024.0,
            ram_total_gb: total_mem / 1024.0 / 1024.0 / 1024.0,
            storage_percent,
            gpu_percent,
            network_mbps,
            battery_percent,
            is_charging,
        }
    }
}
