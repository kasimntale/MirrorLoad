use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Budget {
    pub cpu_percent: u32,
    pub memory_percent: u32,
    pub reserve_mi_b: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Profile {
    Eco,
    Balanced,
    Performance,
    Custom,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Appearance {
    System,
    Light,
    Dark,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Budgets {
    pub eco: Budget,
    pub balanced: Budget,
    pub performance: Budget,
    pub custom: Budget,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub version: u32,
    pub appearance: Appearance,
    pub profile: Profile,
    pub budgets: Budgets,
}

impl Default for Settings {
    fn default() -> Self {
        let budget = |cpu, memory| Budget {
            cpu_percent: cpu,
            memory_percent: memory,
            reserve_mi_b: 2048,
        };
        Self {
            version: 1,
            appearance: Appearance::System,
            profile: Profile::Balanced,
            budgets: Budgets {
                eco: budget(35, 20),
                balanced: budget(55, 30),
                performance: budget(75, 50),
                custom: budget(55, 30),
            },
        }
    }
}

impl Settings {
    pub fn validate(&self) -> Result<(), String> {
        if self.version != 1 {
            return Err("Unsupported settings version. Existing file was preserved.".into());
        }
        for b in [
            &self.budgets.eco,
            &self.budgets.balanced,
            &self.budgets.performance,
            &self.budgets.custom,
        ] {
            if !(10..=90).contains(&b.cpu_percent)
                || !(10..=70).contains(&b.memory_percent)
                || !(256..=65536).contains(&b.reserve_mi_b)
            {
                return Err("Resource budgets are outside supported ranges.".into());
            }
        }
        Ok(())
    }
}

pub fn load(path: &Path) -> Result<Settings, String> {
    let metadata = match fs::metadata(path) {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Settings::default());
        }
        Err(_) => {
            return Err("Cannot read local settings. Check application data permissions.".into());
        }
    };
    if metadata.len() > 8192 {
        return Err("Settings file exceeds the size limit; it was preserved.".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|_| "Cannot read settings file.")?
        .take(8193)
        .read_to_end(&mut bytes)
        .map_err(|_| "Cannot read settings file.")?;
    if bytes.len() > 8192 {
        return Err("Settings file exceeds the size limit; it was preserved.".into());
    }
    let settings: Settings = serde_json::from_slice(&bytes).map_err(
        |_| "Invalid settings file; it was preserved. Repair or move it before retrying.",
    )?;
    settings.validate()?;
    Ok(settings)
}

pub fn save(path: &Path, settings: &Settings) -> Result<Settings, String> {
    settings.validate()?;
    let directory = path.parent().ok_or("Invalid application settings path.")?;
    fs::create_dir_all(directory).map_err(|_| "Cannot create application settings directory.")?;
    let mut temp = tempfile::NamedTempFile::new_in(directory)
        .map_err(|_| "Cannot create temporary settings file.")?;
    let bytes = serde_json::to_vec_pretty(settings).map_err(|_| "Cannot encode settings.")?;
    temp.write_all(&bytes)
        .map_err(|_| "Cannot write settings; previous settings preserved.")?;
    temp.as_file()
        .sync_all()
        .map_err(|_| "Cannot flush settings; previous settings preserved.")?;
    temp.persist(path)
        .map_err(|_| "Cannot replace settings; previous settings preserved.")?;
    Ok(settings.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn defaults_and_all_profiles_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        assert_eq!(load(&path).unwrap(), Settings::default());
        for profile in [
            Profile::Eco,
            Profile::Balanced,
            Profile::Performance,
            Profile::Custom,
        ] {
            let mut s = Settings {
                profile,
                ..Settings::default()
            };
            s.budgets.custom.cpu_percent = 60;
            save(&path, &s).unwrap();
            assert_eq!(load(&path).unwrap(), s);
        }
    }
    #[test]
    fn invalid_and_future_settings_are_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, "broken").unwrap();
        assert!(load(&path).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "broken");
        let mut s = Settings {
            version: 2,
            ..Settings::default()
        };
        assert!(save(&path, &s).is_err());
        s.version = 1;
        s.budgets.eco.cpu_percent = 99;
        assert!(save(&path, &s).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "broken");
    }
    #[test]
    fn write_error_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("file");
        fs::write(&file, "occupied").unwrap();
        assert!(save(&file.join("settings.json"), &Settings::default()).is_err());
    }
    #[test]
    fn oversized_settings_are_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, vec![b' '; 8193]).unwrap();
        assert!(load(&path).unwrap_err().contains("size limit"));
        assert_eq!(fs::metadata(path).unwrap().len(), 8193);
    }
    #[test]
    fn frontend_contract_names_match() {
        let value = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(value["budgets"]["eco"]["reserveMiB"], 2048);
        assert_eq!(value["budgets"]["eco"]["cpuPercent"], 35);
    }
}
