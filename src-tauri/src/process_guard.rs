//! OS helpers for child processes: tying their lifetime to this app (Windows Job Object) and
//! choosing a drive with enough free space for the speech.cpp model cache.

use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::OnceLock;

/// Drives other than C: that may hold (or receive) the speech.cpp model cache, in priority order.
const CACHE_DRIVES: [&str; 3] = ["E:\\", "J:\\", "D:\\"];
/// Below this much free space on C: the model cache is moved to another drive.
const C_LOW_FREE_GB: f64 = 4.0;
/// A drive needs at least this much free space to receive the model cache.
const TARGET_MIN_FREE_GB: f64 = 3.0;

/// Where `LOCALAPPDATA` should point for speech.exe, or `None` to leave it alone. Same rule as the
/// Python backend's `resolve_speech_cpp_env`: a drive that already holds speech.cpp models wins;
/// otherwise, when C: is low on space, the other drive with the most free space (if enough).
pub fn choose_cache_root(
    has_models: impl Fn(&Path) -> bool,
    drive_exists: impl Fn(&str) -> bool,
    free_gb: impl Fn(&str) -> Option<f64>,
) -> Option<PathBuf> {
    for drive in CACHE_DRIVES {
        let cache = Path::new(drive).join("speech_cpp_cache");
        if has_models(&cache.join("speech.cpp").join("models")) {
            return Some(cache);
        }
    }

    let c_free = free_gb("C:\\")?;
    if c_free >= C_LOW_FREE_GB {
        return None;
    }
    CACHE_DRIVES
        .iter()
        .filter(|d| drive_exists(d))
        .filter_map(|d| free_gb(d).map(|f| (*d, f)))
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .filter(|(_, f)| *f >= TARGET_MIN_FREE_GB)
        .map(|(d, _)| Path::new(d).join("speech_cpp_cache"))
}

/// The model cache root for this process, decided once so that `serve`, `voice` and `tts` never
/// end up using different caches when C: hovers around the threshold.
pub fn speech_cpp_cache_root() -> Option<&'static Path> {
    static ROOT: OnceLock<Option<PathBuf>> = OnceLock::new();
    ROOT.get_or_init(|| {
        if !cfg!(target_os = "windows") {
            return None;
        }
        let root = choose_cache_root(|p| p.exists(), |d| Path::new(d).exists(), disk_free_gb)?;
        if let Err(e) = std::fs::create_dir_all(&root) {
            eprintln!("[speech.cpp] Cannot create model cache {:?}: {}", root, e);
            return None;
        }
        println!("[speech.cpp] Model cache redirected to {:?}", root);
        Some(root)
    })
    .as_deref()
}

#[cfg(target_os = "windows")]
fn disk_free_gb(drive: &str) -> Option<f64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let wide: Vec<u16> = std::ffi::OsStr::new(drive).encode_wide().chain(Some(0)).collect();
    let mut available: u64 = 0;
    // SAFETY: `wide` is NUL-terminated and outlives the call; the out pointers are valid or null.
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, std::ptr::null_mut(), std::ptr::null_mut()) };
    (ok != 0).then(|| available as f64 / (1024.0 * 1024.0 * 1024.0))
}

#[cfg(not(target_os = "windows"))]
fn disk_free_gb(_drive: &str) -> Option<f64> {
    None
}

#[cfg(target_os = "windows")]
mod job {
    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    /// A job whose processes are killed by the OS once its last handle closes.
    pub struct KillOnCloseJob(pub HANDLE);
    // SAFETY: a job handle is a kernel object handle usable from any thread.
    unsafe impl Send for KillOnCloseJob {}
    unsafe impl Sync for KillOnCloseJob {}

    impl KillOnCloseJob {
        pub fn create() -> Result<Self, String> {
            // SAFETY: plain Win32 calls; `info` lives across the call and its size is passed.
            unsafe {
                let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if handle.is_null() {
                    return Err(format!("CreateJobObjectW failed: {}", std::io::Error::last_os_error()));
                }
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let ok = SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const _,
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if ok == 0 {
                    let err = std::io::Error::last_os_error();
                    windows_sys::Win32::Foundation::CloseHandle(handle);
                    return Err(format!("SetInformationJobObject failed: {}", err));
                }
                Ok(Self(handle))
            }
        }

        pub fn assign(&self, process: HANDLE) -> Result<(), String> {
            // SAFETY: both handles are valid for the duration of the call.
            let ok = unsafe { AssignProcessToJobObject(self.0, process) };
            if ok == 0 {
                Err(format!("AssignProcessToJobObject failed: {}", std::io::Error::last_os_error()))
            } else {
                Ok(())
            }
        }
    }
}

/// Make `child` die together with this app, even if the app crashes or is killed and never runs
/// its exit handlers. The process-wide job handle is intentionally never closed: closing it is
/// what kills the children, and the OS does that when this process ends.
pub fn tie_to_app_lifetime(child: &Child) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::io::AsRawHandle;
        static JOB: OnceLock<Result<job::KillOnCloseJob, String>> = OnceLock::new();
        let job = JOB.get_or_init(job::KillOnCloseJob::create).as_ref().map_err(|e| e.clone())?;
        job.assign(child.as_raw_handle() as _)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = child;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn free(map: &'static [(&'static str, f64)]) -> impl Fn(&str) -> Option<f64> {
        move |d| map.iter().find(|(k, _)| *k == d).map(|(_, v)| *v)
    }

    #[test]
    fn drive_with_existing_models_wins_regardless_of_space() {
        let root = choose_cache_root(
            |p| p.starts_with("J:\\"),
            |_| true,
            free(&[("C:\\", 100.0), ("E:\\", 500.0), ("J:\\", 1.0)]),
        );
        assert_eq!(root, Some(Path::new("J:\\").join("speech_cpp_cache")));
    }

    #[test]
    fn enough_space_on_c_keeps_the_default_cache() {
        let root = choose_cache_root(|_| false, |_| true, free(&[("C:\\", 4.0), ("E:\\", 500.0)]));
        assert_eq!(root, None);
    }

    #[test]
    fn low_c_moves_to_the_drive_with_most_free_space() {
        let root = choose_cache_root(
            |_| false,
            |d| d != "E:\\",
            free(&[("C:\\", 1.5), ("E:\\", 900.0), ("J:\\", 20.0), ("D:\\", 50.0)]),
        );
        assert_eq!(root, Some(Path::new("D:\\").join("speech_cpp_cache")));
    }

    #[test]
    fn low_c_without_a_roomy_drive_keeps_the_default_cache() {
        let root = choose_cache_root(|_| false, |_| true, free(&[("C:\\", 1.0), ("D:\\", 2.5)]));
        assert_eq!(root, None);
        // Unknown C: free space (query failed) never redirects
        assert_eq!(choose_cache_root(|_| false, |_| true, free(&[("D:\\", 500.0)])), None);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn closing_the_job_kills_its_processes() {
        use std::os::windows::io::AsRawHandle;
        use std::os::windows::process::CommandExt;

        let mut child = std::process::Command::new("ping")
            .args(["-n", "30", "127.0.0.1"])
            .stdout(std::process::Stdio::null())
            .creation_flags(0x08000000)
            .spawn()
            .unwrap();
        let job = job::KillOnCloseJob::create().unwrap();
        job.assign(child.as_raw_handle() as _).unwrap();
        assert!(child.try_wait().unwrap().is_none());

        // SAFETY: the handle came from CreateJobObjectW and is closed exactly once.
        unsafe { windows_sys::Win32::Foundation::CloseHandle(job.0) };
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while child.try_wait().unwrap().is_none() {
            assert!(std::time::Instant::now() < deadline, "child survived closing its job");
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
    }
}
