//! OS helpers for child processes: tying their lifetime to this app (Windows Job Object).

use std::process::Child;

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
        use std::sync::OnceLock;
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
