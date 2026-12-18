use serde::{Deserialize, Serialize};

#[derive(Serialize)]
pub struct ScannedPersonaHit {
    pub name: String,
    pub category: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<u32>,
    pub preview: String,
    pub excerpt: String,
}

pub fn classify_ars_magica_category(excerpt: &str) -> &'static str {
    let normalized = excerpt.replace("**", "").replace(['–', '—'], "-");
    let lower = normalized.to_lowercase();
    for line in normalized.lines() {
        let ll = line.trim().to_lowercase();
        if ll.starts_with("characteristics:") {
            if ll.contains("cun ") || ll.contains("cun+") || ll.contains("cun-") {
                return "creature";
            }
            break;
        }
    }
    if (lower.contains("magic might")
        || lower.contains("faerie might")
        || lower.contains("infernal might")
        || lower.contains("divine might")
        || lower.contains("might:"))
        && !lower.contains("arts:")
    {
        return "creature";
    }
    if lower.contains("arts:") || lower.contains("hermetic magus") || lower.contains("the gift") {
        return "magus";
    }
    if lower.contains("confidence score:") || lower.contains("virtues and flaws:") {
        return "companion";
    }
    "grog"
}

pub fn format_sr_header_title(raw: &str) -> String {
    let collapsed: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let lower = collapsed.to_lowercase();
    let mut chars = lower.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

pub fn find_sr_archetype_header_on_page(lines: &[&str], idx: usize) -> Option<String> {
    let parse_header = |line: &str| -> Option<String> {
        let lower = line.to_lowercase();
        if !line.contains("//") || (!lower.contains("archétypes") && !lower.contains("archetypes"))
        {
            return None;
        }
        for part in line.split("//") {
            let trimmed = part.trim();
            let tl = trimmed.to_lowercase();
            if !trimmed.is_empty() && tl != "archétypes" && tl != "archetypes" {
                let formatted = format_sr_header_title(trimmed);
                if formatted.len() >= 3 {
                    return Some(formatted);
                }
            }
        }
        None
    };

    let back_limit = idx.saturating_sub(45);
    for j in (back_limit..=idx).rev() {
        let trimmed = lines[j].trim();
        if j < idx && trimmed.starts_with("[[PAGE ") {
            break;
        }
        if let Some(title) = parse_header(trimmed) {
            return Some(title);
        }
    }
    let fwd_limit = (idx + 140).min(lines.len());
    for line in &lines[idx + 1..fwd_limit] {
        let trimmed = line.trim();
        if trimmed.starts_with("[[PAGE ") {
            break;
        }
        if let Some(title) = parse_header(trimmed) {
            return Some(title);
        }
    }
    None
}

pub fn page_has_sr_creature_header(lines: &[&str], idx: usize) -> bool {
    let is_creature_hdr = |line: &str| -> bool {
        let lower = line.to_lowercase();
        line.contains("//")
            && (lower.contains("créatures")
                || lower.contains("creatures")
                || lower.contains("critters")
                || lower.contains("bestiaire"))
    };

    let back_limit = idx.saturating_sub(80);
    for j in (back_limit..=idx).rev() {
        let trimmed = lines[j].trim();
        if j < idx && trimmed.starts_with("[[PAGE ") {
            break;
        }
        if is_creature_hdr(trimmed) {
            return true;
        }
    }
    let fwd_limit = (idx + 140).min(lines.len());
    for line in &lines[idx + 1..fwd_limit] {
        let trimmed = line.trim();
        if trimmed.starts_with("[[PAGE ") {
            break;
        }
        if is_creature_hdr(trimmed) {
            return true;
        }
    }
    false
}

pub fn scan_text_for_character_hits(full_text: &str, system_id: &str) -> Vec<ScannedPersonaHit> {
    let sys = system_id.trim().to_ascii_lowercase();
    let sys_compact = sys.replace(['-', '_'], "");
    let allow_am5 = sys_compact.starts_with("arsmagica") || sys == "generic";
    let allow_dnd = sys_compact.starts_with("dnd5e") || sys == "generic";
    let allow_sr = sys_compact.starts_with("shadowrun") || sys == "generic";

    let lines: Vec<&str> = full_text.lines().collect();
    let mut hits: Vec<ScannedPersonaHit> = Vec::new();
    let mut seen_names: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut current_page: Option<u32> = None;

    for (idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("[[PAGE ") {
            if let Some(num_str) = rest.strip_suffix("]]") {
                if let Ok(p) = num_str.trim().parse::<u32>() {
                    current_page = Some(p);
                }
            }
            continue;
        }
        let lower = trimmed.to_lowercase();
        let lower_norm = lower.replace(['\u{202f}', '\u{a0}'], " ");

        let next_window = lines[idx..(idx + 10).min(lines.len())]
            .join(" ")
            .to_lowercase();

        let is_am5_anchor = allow_am5
            && (lower.starts_with("characteristics:")
                || lower.starts_with("**characteristics")
                || (lower.contains("int ") && lower.contains("per ") && lower.contains("pre "))
                || (lower.starts_with("arts:") && lower.len() < 120));

        let ac_prefix = lower.starts_with("classe d'armure ")
            || lower.starts_with("classe d’armure ")
            || lower.starts_with("armor class ");
        let has_digit = trimmed.chars().any(|c| c.is_ascii_digit())
            || (ac_prefix
                && trimmed
                    .split_whitespace()
                    .skip(2)
                    .any(|tok| matches!(tok, "IO" | "I0" | "l0" | "lO")));
        let is_dnd_anchor = allow_dnd
            && has_digit
            && ac_prefix
            && lower.len() < 75
            && (next_window.contains("points de vie") || next_window.contains("hit points"));

        let is_sr_contact_anchor = (lower_norm.starts_with("utilisations :")
            || lower_norm.starts_with("utilisations:")
            || lower_norm.starts_with("uses:")
            || ((lower_norm.starts_with("connexion")
                || lower_norm.starts_with("réseau")
                || lower_norm.starts_with("connection"))
                && lower_norm.contains(':')
                && trimmed.chars().any(|c| c.is_ascii_digit())
                && (next_window.contains("loyaut") || next_window.contains("loyalty"))))
            && lower_norm.len() < 160;
        let has_sr_attr_grid = (lower == "con"
            || lower == "bod"
            || lower.starts_with("con agi")
            || lower.starts_with("bod agi"))
            && next_window.contains("agi")
            && (next_window.contains("réa") || next_window.contains("rea"))
            && (next_window.contains("for") || next_window.contains("str"))
            && (next_window.contains("vol") || next_window.contains("wil"))
            && next_window.contains("log")
            && next_window.contains("int")
            && next_window.contains("cha");
        let is_sr_stat_anchor = has_sr_attr_grid
            || ((lower.starts_with("shadow amps") || lower.starts_with("atouts :"))
                && (next_window.contains("agil")
                    || next_window.contains("logi")
                    || next_window.contains("force")
                    || next_window.contains("strength")));
        let is_sr_anchor =
            allow_sr && (is_sr_contact_anchor || is_sr_stat_anchor) && lower.len() < 160;

        if is_am5_anchor || is_dnd_anchor || is_sr_anchor {
            let sr_official_archetype = if allow_sr && is_sr_stat_anchor && !is_sr_contact_anchor {
                find_sr_archetype_header_on_page(&lines, idx)
            } else {
                None
            };
            let is_sr_official_archetype = sr_official_archetype.is_some();
            // Walk backward up to 25 lines to find the closest clean title / character name
            let mut candidate_name = sr_official_archetype.unwrap_or_default();
            let mut subtitle_fallback = String::new();
            let back_start = idx.saturating_sub(25);
            if candidate_name.is_empty() {
                for j in (back_start..idx).rev() {
                    let prev = lines[j]
                        .trim()
                        .trim_start_matches('#')
                        .trim_matches('*')
                        .trim();
                    if prev.is_empty() {
                        continue;
                    }
                    let pl = prev.to_lowercase();

                    if is_dnd_anchor {
                        let starts_upper_alpha = prev
                            .chars()
                            .next()
                            .is_some_and(|c| c.is_alphabetic() && c.is_uppercase());
                        let is_strict_subtitle = (idx - j) <= 3
                            && starts_upper_alpha
                            && !prev.contains(':')
                            && !prev.contains('.')
                            && prev.len() <= 70
                            && (pl.starts_with("bête ")
                                || pl.starts_with("humanoïde")
                                || pl.starts_with("mort-vivant")
                                || pl.starts_with("fiélon")
                                || pl.starts_with("fié/on")
                                || pl.starts_with("fée ")
                                || pl.starts_with("dragon ")
                                || pl.starts_with("créature ")
                                || pl.starts_with("monstruosité")
                                || pl.starts_with("aberration")
                                || pl.starts_with("géant ")
                                || pl.starts_with("élémentaire")
                                || pl.starts_with("plante ")
                                || pl.starts_with("vase ")
                                || pl.starts_with("céleste")
                                || pl.starts_with("tiny ")
                                || pl.starts_with("small ")
                                || pl.starts_with("medium ")
                                || pl.starts_with("large ")
                                || pl.starts_with("huge ")
                                || pl.starts_with("gargantuan "));
                        if subtitle_fallback.is_empty() && is_strict_subtitle {
                            subtitle_fallback = split_outside_parens(prev, ',')
                                .into_iter()
                                .next()
                                .unwrap_or_else(|| prev.to_string())
                                .trim()
                                .replace("Fié/on", "Fiélon");
                        }

                        let hits_prev_statblock = pl == "actions"
                            || pl == "réactions"
                            || pl == "reactions"
                            || pl.starts_with("classe d'armure")
                            || pl.starts_with("classe d’armure")
                            || pl.starts_with("armor class")
                            || pl.starts_with("points de vie")
                            || pl.starts_with("hit points")
                            || pl.starts_with("dangerosité")
                            || pl.starts_with("facteur de puissance")
                            || pl.starts_with("challenge")
                            || pl.starts_with("langues")
                            || pl.starts_with("sens ")
                            || pl.starts_with("immunité")
                            || pl.starts_with("résistance")
                            || pl.starts_with("vulnérabilité")
                            || pl.contains("pour toucher")
                            || pl.contains("to hit");
                        if hits_prev_statblock {
                            break;
                        }
                    }

                    let word_count = prev.split_whitespace().count();
                    let starts_upper = prev
                        .chars()
                        .next()
                        .is_some_and(|c| c.is_alphabetic() && c.is_uppercase());
                    let mostly_letters = prev
                        .chars()
                        .filter(|c| {
                            c.is_alphabetic() || c.is_whitespace() || *c == '-' || *c == '\''
                        })
                        .count()
                        * 10
                        >= prev.chars().count() * 7;
                    if prev.len() >= 3
                        && prev.len() <= 45
                        && word_count <= 5
                        && starts_upper
                        && mostly_letters
                    {
                        let generic_heading = matches!(
                            pl.as_str(),
                            "actions"
                                | "réactions"
                                | "reactions"
                                | "capacités"
                                | "traits"
                                | "combat"
                                | "sorts"
                                | "spells"
                                | "équipement"
                                | "equipment"
                                | "description"
                                | "annexe"
                                | "appendice"
                                | "caractéristiques"
                                | "compétences"
                                | "for"
                                | "dex"
                                | "oex"
                                | "con"
                                | "int"
                                | "sag"
                                | "cha"
                                | "str"
                                | "wis"
                        );
                        let unbalanced_parens = prev.chars().filter(|&c| c == '(').count()
                            != prev.chars().filter(|&c| c == ')').count();
                        let too_many_commas = prev.matches(',').count() >= 2;
                        let skill_with_spec = prev.contains('(') && prev.contains('+');
                        let is_mechanical_header = pl.starts_with("maj ")
                            || pl.starts_with("min ")
                            || (pl.contains("maj ") && pl.contains("min "))
                            || pl.starts_with("vd ")
                            || pl.starts_with("ia ")
                            || pl.starts_with("sd ")
                            || pl.starts_with("atout")
                            || pl.starts_with("action")
                            || pl.starts_with("tableau")
                            || pl.starts_with("exemple")
                            || pl.starts_with("[[page ")
                            || matches!(
                                pl.as_str(),
                                "déplacement"
                                    | "deplacement"
                                    | "initiative"
                                    | "armure"
                                    | "moniteur"
                                    | "moniteurs"
                                    | "attributs"
                                    | "i/di"
                            );
                        let skip = generic_heading
                            || unbalanced_parens
                            || too_many_commas
                            || skill_with_spec
                            || is_mechanical_header
                            || prev.contains(':')
                            || pl.starts_with("characteristics")
                            || pl.starts_with("virtues")
                            || pl.starts_with("flaws")
                            || pl.starts_with("size:")
                            || pl.starts_with("age:")
                            || pl.starts_with("page ")
                            || pl.starts_with("classe d'armure")
                            || pl.starts_with("classe d’armure")
                            || pl.starts_with("points de vie")
                            || pl.starts_with("vitesse")
                            || pl.starts_with("dangerosité")
                            || pl.starts_with("facteur de puissance")
                            || pl.starts_with("challenge")
                            || pl.starts_with("sens")
                            || pl.starts_with("langues")
                            || pl.starts_with("compétence")
                            || pl.starts_with("jet de sauvegarde")
                            || pl.starts_with("jets de sauvegarde")
                            || pl.starts_with("vulnérabilité")
                            || pl.starts_with("résistance")
                            || pl.starts_with("immunité")
                            || pl.starts_with("damage ")
                            || pl.starts_with("condition ")
                            || pl.starts_with("saving throws")
                            || pl.starts_with("skills")
                            || pl.starts_with("senses")
                            || pl.starts_with("languages")
                            || pl.starts_with("durée")
                            || pl.starts_with("portée")
                            || pl.starts_with("composantes")
                            || pl.starts_with("temps d'incantation")
                            || pl.starts_with("armor class")
                            || pl.starts_with("hit points")
                            || pl.starts_with("speed")
                            || pl.starts_with("for ")
                            || pl.starts_with("str ")
                            || pl.starts_with("humanoïde")
                            || pl.starts_with("mort-vivant")
                            || pl.starts_with("créature")
                            || pl.starts_with("bête")
                            || pl.starts_with("fiélon")
                            || pl.starts_with("fié/on")
                            || pl.starts_with("fée")
                            || pl.starts_with("monstruosité")
                            || pl.starts_with("aberration")
                            || pl.starts_with("artificiel")
                            || pl.starts_with("élémentaire")
                            || pl.starts_with("géant")
                            || pl.starts_with("dragon ")
                            || pl.starts_with("medium ")
                            || pl.starts_with("large ")
                            || pl.starts_with("small ")
                            || pl.starts_with("tiny ")
                            || pl.starts_with("huge ")
                            || pl.starts_with("gargantuan ")
                            || prev.ends_with('.')
                            || prev.ends_with(',')
                            || prev.ends_with(';')
                            || prev.ends_with(':')
                            || prev.starts_with('(')
                            || prev.chars().next().is_some_and(|c| c.is_ascii_digit())
                            || prev.chars().all(|c| c.is_numeric() || c.is_whitespace());
                        if !skip {
                            candidate_name = prev.to_string();
                            break;
                        }
                    }
                }
            }
            if candidate_name.is_empty() && is_dnd_anchor && !subtitle_fallback.is_empty() {
                let ac_num = trimmed.split_whitespace().find_map(|w| {
                    w.trim_matches(|c: char| !c.is_ascii_digit())
                        .parse::<i64>()
                        .ok()
                });
                candidate_name = match ac_num {
                    Some(n) => format!("{} (CA {})", subtitle_fallback, n),
                    None => subtitle_fallback,
                };
            }
            if !candidate_name.is_empty() && seen_names.insert(candidate_name.to_lowercase()) {
                let start = idx.saturating_sub(20);
                let end = (idx + 185).min(lines.len());
                let excerpt_full = lines[start..end].join("\n");
                let excerpt: String = excerpt_full.chars().take(14000).collect();
                let excerpt_lower = excerpt.to_lowercase();
                let category = if is_dnd_anchor {
                    "dnd_npc".to_string()
                } else if is_sr_contact_anchor {
                    "contact".to_string()
                } else if is_sr_anchor {
                    let looks_like_grunt = excerpt_lower.contains("professionnalisme")
                        || excerpt_lower.contains("figurant")
                        || excerpt_lower.contains("lieutenant");
                    if is_sr_official_archetype
                        || (!looks_like_grunt
                            && excerpt_lower.contains("style de vie")
                            && excerpt_lower.contains("nuyens"))
                    {
                        "archetype".to_string()
                    } else if page_has_sr_creature_header(&lines, idx)
                        || (!looks_like_grunt
                            && (excerpt_lower.contains("pouvoirs :")
                                || excerpt_lower.contains("pouvoirs\u{202f}:")
                                || excerpt_lower.contains("faiblesses :")
                                || excerpt_lower.contains("faiblesses\u{202f}:")
                                || excerpt_lower.contains("weaknesses:")
                                || excerpt_lower.contains("armure naturelle")
                                || excerpt_lower.contains("dragon ")
                                || excerpt_lower.contains("esprits des")
                                || excerpt_lower.contains("esprit d")))
                    {
                        "creature".to_string()
                    } else {
                        "npc".to_string()
                    }
                } else {
                    classify_ars_magica_category(&excerpt).to_string()
                };
                let preview: String = if is_sr_anchor {
                    let role_label = match category.as_str() {
                        "archetype" => "Archétype PJ SR6",
                        "contact" => "Contact SR6",
                        "creature" => "Créature / Esprit SR6",
                        _ => "PNJ / Antagoniste SR6",
                    };
                    match current_page {
                        Some(p) => format!("p. {} • {}", p, role_label),
                        None => role_label.to_string(),
                    }
                } else {
                    let base: String = trimmed.chars().take(120).collect();
                    match current_page {
                        Some(p) => format!("p. {} • {}", p, base),
                        None => base,
                    }
                };
                hits.push(ScannedPersonaHit {
                    name: candidate_name,
                    category,
                    page: current_page,
                    preview,
                    excerpt,
                });
                if hits.len() >= 120 {
                    break;
                }
            }
        }
    }

    // Fallback: Markdown headings only for non-PDF structured Markdown files when no stat anchor matched
    if hits.is_empty() && !full_text.contains("[[PAGE ") {
        for (idx, line) in lines.iter().enumerate() {
            let trimmed = line.trim();
            if let Some(h) = trimmed
                .strip_prefix("### ")
                .or_else(|| trimmed.strip_prefix("## "))
            {
                let clean = h.trim().trim_matches('*').trim();
                if clean.len() >= 3 && clean.len() <= 60 && seen_names.insert(clean.to_lowercase())
                {
                    let end = (idx + 40).min(lines.len());
                    let excerpt: String = lines[idx..end].join("\n").chars().take(4000).collect();
                    let category = if sys.starts_with("ars_magica") {
                        classify_ars_magica_category(&excerpt).to_string()
                    } else if sys.starts_with("dnd_5e") {
                        "dnd_npc".to_string()
                    } else if sys.starts_with("shadowrun") {
                        "runner".to_string()
                    } else {
                        "entity".to_string()
                    };
                    hits.push(ScannedPersonaHit {
                        name: clean.to_string(),
                        category,
                        page: None,
                        preview: "Section détectée".to_string(),
                        excerpt,
                    });
                    if hits.len() >= 25 {
                        break;
                    }
                }
            }
        }
    }

    hits
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct ExtractedStructuredPersona {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub archetype: String,
    #[serde(default)]
    pub theater_system: String,
    #[serde(default)]
    pub bio: String,
    #[serde(default)]
    pub sheet_data: serde_json::Value,
}

pub fn parse_signed_i64(token: &str) -> Option<i64> {
    let cleaned = token
        .trim()
        .replace(['–', '—'], "-")
        .trim_matches(|c: char| !c.is_ascii_digit() && c != '-' && c != '+')
        .to_string();
    cleaned.parse::<i64>().ok()
}

pub fn split_outside_parens(text: &str, sep: char) -> Vec<String> {
    let mut parts = Vec::new();
    let mut cur = String::new();
    let mut depth = 0usize;
    for ch in text.chars() {
        match ch {
            '(' => {
                depth += 1;
                cur.push(ch);
            }
            ')' => {
                depth = depth.saturating_sub(1);
                cur.push(ch);
            }
            c if c == sep && depth == 0 => {
                if !cur.trim().is_empty() {
                    parts.push(cur.trim().to_string());
                }
                cur.clear();
            }
            _ => cur.push(ch),
        }
    }
    if !cur.trim().is_empty() {
        parts.push(cur.trim().to_string());
    }
    parts
}

pub fn parse_ars_magica_stat_block(
    name: &str,
    excerpt: &str,
) -> Option<ExtractedStructuredPersona> {
    let normalized = excerpt.replace(['–', '—'], "-");
    let mut characteristics = serde_json::Map::new();
    let mut techniques = serde_json::Map::new();
    let mut forms = serde_json::Map::new();
    let mut identity = serde_json::Map::new();
    let mut abilities: Vec<serde_json::Value> = Vec::new();
    let mut virtues_flaws: Vec<serde_json::Value> = Vec::new();
    let mut spells: Vec<serde_json::Value> = Vec::new();
    let mut traits_rep: Vec<serde_json::Value> = Vec::new();
    let mut equipment_note = String::new();

    for house in [
        "Bjornaer",
        "Bonisagus",
        "Criamon",
        "Ex Miscellanea",
        "Flambeau",
        "Guernicus",
        "Jerbiton",
        "Mercere",
        "Merinita",
        "Tremere",
        "Tytalus",
        "Verditius",
    ] {
        if normalized.contains(house) {
            identity.insert("house".into(), serde_json::json!(house));
            break;
        }
    }

    for raw_line in normalized.lines() {
        let plain = raw_line
            .replace("**", "")
            .replace("\\*", "")
            .trim()
            .to_string();
        if plain.is_empty() {
            continue;
        }
        let lower = plain.to_lowercase();

        if lower.starts_with("characteristics:") {
            let rest = &plain["characteristics:".len()..];
            for item in rest.split(',') {
                let mut words = item.split_whitespace();
                if let (Some(k), Some(v)) = (words.next(), words.next()) {
                    if let Some(num) = parse_signed_i64(v) {
                        let mapped = match k {
                            "Int" => Some("Intelligence"),
                            "Per" => Some("Perception"),
                            "Str" => Some("Force"),
                            "Sta" => Some("Endurance"),
                            "Pre" => Some("Présence"),
                            "Com" => Some("Communication"),
                            "Dex" => Some("Dextérité"),
                            "Qik" => Some("Vivacité"),
                            "Cun" => Some("Intelligence"),
                            _ => None,
                        };
                        if let Some(m) = mapped {
                            characteristics.insert(m.into(), serde_json::json!(num));
                        }
                    }
                }
            }
        } else if lower.starts_with("arts:") {
            let rest = &plain["arts:".len()..];
            let unified = rest.replace(';', ",");
            for item in unified.split(',') {
                let mut words = item.split_whitespace();
                if let (Some(k), Some(v)) = (words.next(), words.next()) {
                    if let Some(num) = parse_signed_i64(v) {
                        match k {
                            "Cr" => {
                                techniques.insert("Creo".into(), serde_json::json!(num));
                            }
                            "In" => {
                                techniques.insert("Intellego".into(), serde_json::json!(num));
                            }
                            "Mu" => {
                                techniques.insert("Muto".into(), serde_json::json!(num));
                            }
                            "Pe" => {
                                techniques.insert("Perdo".into(), serde_json::json!(num));
                            }
                            "Re" => {
                                techniques.insert("Rego".into(), serde_json::json!(num));
                            }
                            "An" => {
                                forms.insert("Animal".into(), serde_json::json!(num));
                            }
                            "Aq" => {
                                forms.insert("Aquam".into(), serde_json::json!(num));
                            }
                            "Au" => {
                                forms.insert("Auram".into(), serde_json::json!(num));
                            }
                            "Co" => {
                                forms.insert("Corpus".into(), serde_json::json!(num));
                            }
                            "He" => {
                                forms.insert("Herbam".into(), serde_json::json!(num));
                            }
                            "Ig" => {
                                forms.insert("Ignem".into(), serde_json::json!(num));
                            }
                            "Im" => {
                                forms.insert("Imaginem".into(), serde_json::json!(num));
                            }
                            "Me" => {
                                forms.insert("Mentem".into(), serde_json::json!(num));
                            }
                            "Te" => {
                                forms.insert("Terram".into(), serde_json::json!(num));
                            }
                            "Vi" => {
                                forms.insert("Vim".into(), serde_json::json!(num));
                            }
                            _ => {}
                        }
                    }
                }
            }
        } else if lower.contains("age:") && lower.contains("confidence") {
            let tokens: Vec<&str> = plain.split_whitespace().collect();
            for i in 0..tokens.len() {
                let t = tokens[i].to_lowercase();
                if t == "age:" && i + 1 < tokens.len() {
                    if let Some(age) = parse_signed_i64(tokens[i + 1]) {
                        identity.insert("age".into(), serde_json::json!(age));
                    }
                    if i + 2 < tokens.len() && tokens[i + 2].starts_with('(') {
                        if let Some(app) = parse_signed_i64(tokens[i + 2]) {
                            identity.insert("apparent_age".into(), serde_json::json!(app));
                        }
                    }
                } else if t == "decrepitude:" && i + 1 < tokens.len() {
                    if let Some(dec) = parse_signed_i64(tokens[i + 1]) {
                        identity.insert("decrepitude".into(), serde_json::json!(dec));
                    }
                } else if t == "score:" && i > 0 {
                    let prev = tokens[i - 1].to_lowercase();
                    if prev == "warping" && i + 1 < tokens.len() {
                        if let Some(w) = parse_signed_i64(tokens[i + 1]) {
                            identity.insert("warping".into(), serde_json::json!(w));
                        }
                    } else if prev == "confidence" && i + 1 < tokens.len() {
                        if let Some(c) = parse_signed_i64(tokens[i + 1]) {
                            identity.insert("confidence_score".into(), serde_json::json!(c));
                        }
                        if i + 2 < tokens.len() && tokens[i + 2].starts_with('(') {
                            if let Some(cp) = parse_signed_i64(tokens[i + 2]) {
                                identity.insert("confidence_points".into(), serde_json::json!(cp));
                            }
                        }
                    }
                }
            }
        } else if lower.starts_with("virtues and flaws:") {
            let rest = &plain["virtues and flaws:".len()..];
            for entry in rest.replace(';', ",").split(',') {
                let clean = entry.trim();
                if !clean.is_empty() {
                    virtues_flaws.push(serde_json::json!({
                        "name": clean,
                        "kind": "Vertu / Vice",
                        "cost": "",
                        "notes": ""
                    }));
                }
            }
        } else if lower.starts_with("personality traits:") {
            let rest = plain.split("Reputations:").next().unwrap_or(&plain);
            let after_label = &rest["personality traits:".len()..];
            for entry in after_label.split(',') {
                let clean = entry.trim();
                if clean.is_empty() {
                    continue;
                }
                let mut words: Vec<&str> = clean.split_whitespace().collect();
                if let Some(last) = words.pop() {
                    if let Some(score) = parse_signed_i64(last) {
                        traits_rep.push(serde_json::json!({
                            "name": words.join(" "),
                            "score": score,
                            "kind": "Trait de Personnalité"
                        }));
                    }
                }
            }
        } else if lower.starts_with("abilities:") {
            let rest = &plain["abilities:".len()..];
            for entry in split_outside_parens(rest, ',') {
                let (before_paren, specialty) = match (entry.find('('), entry.rfind(')')) {
                    (Some(s), Some(e)) if e > s => (
                        entry[..s].trim().to_string(),
                        entry[s + 1..e].trim().to_string(),
                    ),
                    _ => (entry.trim().to_string(), String::new()),
                };
                let mut words: Vec<&str> = before_paren.split_whitespace().collect();
                let score = words
                    .last()
                    .and_then(|w| parse_signed_i64(w))
                    .inspect(|_| {
                        words.pop();
                    })
                    .unwrap_or(0);
                let ab_name = words.join(" ");
                if !ab_name.is_empty() {
                    abilities.push(serde_json::json!({
                        "name": ab_name,
                        "specialty": specialty,
                        "score": score,
                        "xp": 0
                    }));
                }
            }
        } else if lower.starts_with("equipment:") {
            equipment_note = plain["equipment:".len()..].trim().to_string();
        } else if raw_line.trim_start().starts_with('*')
            && plain.contains('(')
            && plain.contains("):")
        {
            if let (Some(lp), Some(rp)) = (plain.find('('), plain.find("):")) {
                if lp > 1 && rp > lp {
                    let spell_name = plain[..lp].trim().trim_matches('*').trim().to_string();
                    let tag = plain[lp + 1..rp].trim();
                    let notes = plain[rp + 2..].trim().to_string();
                    let art_code: String = tag
                        .chars()
                        .take_while(|c| c.is_ascii_alphabetic())
                        .collect();
                    let lvl_str: String = tag[art_code.len()..]
                        .chars()
                        .take_while(|c| c.is_ascii_digit())
                        .collect();
                    if art_code.len() == 4 && !lvl_str.is_empty() {
                        spells.push(serde_json::json!({
                            "name": spell_name,
                            "art": art_code,
                            "level": lvl_str.parse::<i64>().unwrap_or(0),
                            "range_duration_target": tag,
                            "mastery": 0,
                            "notes": notes
                        }));
                    }
                }
            }
        }
    }

    if characteristics.is_empty() && techniques.is_empty() && forms.is_empty() {
        return None;
    }

    let category = classify_ars_magica_category(excerpt);
    let default_archetype = match category {
        "creature" => "Créature / Bête",
        "companion" => "Compagnon",
        "grog" => "Grog / Soldat",
        _ => "Mage Hermétique",
    };
    let archetype_str = if category == "magus" {
        identity
            .get("house")
            .and_then(|v| v.as_str())
            .unwrap_or(default_archetype)
            .to_string()
    } else {
        default_archetype.to_string()
    };

    let bio = if equipment_note.is_empty() {
        format!(
            "Fiche Ars Magica 5e extraite pour {} ({}).",
            name, archetype_str
        )
    } else {
        format!("Équipement : {}", equipment_note)
    };
    let (extracted_desc, extracted_bg) = extract_narrative_lore(excerpt, name, false);

    Some(ExtractedStructuredPersona {
        name: name.to_string(),
        archetype: archetype_str,
        theater_system: "Ars Magica 5e".to_string(),
        bio,
        sheet_data: serde_json::json!({
            "persona_category": category,
            "description": extracted_desc,
            "background": extracted_bg,
            "identity": identity,
            "characteristics": characteristics,
            "techniques": techniques,
            "forms": forms,
            "abilities": abilities,
            "virtues_flaws": virtues_flaws,
            "spells": spells,
            "traits_reputations": traits_rep
        }),
    })
}

fn extract_narrative_lore(excerpt: &str, name: &str, stop_at_statblock: bool) -> (String, String) {
    let normalized = excerpt
        .replace("\r\n", "\n")
        .replace("\u{00AD}\n", "")
        .replace('\u{00AD}', "");
    let lines: Vec<&str> = normalized.lines().map(str::trim).collect();
    let name_lower = name.trim().to_lowercase();
    let start_idx = lines
        .iter()
        .position(|l| {
            let clean = l.replace("**", "").trim().to_lowercase();
            !name_lower.is_empty() && (clean == name_lower || clean.contains(&name_lower))
        })
        .unwrap_or(0);

    let mut paragraphs: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut in_statblock = false;
    let mut in_stat_continuation = false;
    let mut in_actions = false;
    let mut actions_has_entry = false;
    let mut saw_blank_after_action = false;

    for &raw in lines.iter().skip((start_idx + 1).min(lines.len())) {
        let plain = raw.replace("**", "").trim().to_string();
        if plain.is_empty() {
            if !current.is_empty() {
                paragraphs.push(std::mem::take(&mut current));
            }
            in_stat_continuation = false;
            if in_actions && actions_has_entry {
                saw_blank_after_action = true;
            }
            continue;
        }

        let lower = plain.to_lowercase();
        let is_all_caps_heading = plain.len() >= 3
            && plain.len() <= 50
            && plain.chars().any(|c| c.is_alphabetic())
            && !plain.chars().any(|c| c.is_lowercase())
            && !matches!(
                lower.as_str(),
                "actions"
                    | "réactions"
                    | "reactions"
                    | "traits"
                    | "for"
                    | "dex"
                    | "oex"
                    | "con"
                    | "int"
                    | "sag"
                    | "wis"
                    | "cha"
            )
            && !is_standalone_ability_fragment(&plain);

        // Stop if a new section/spell/creature heading appears after the current entity's prose or statblock started.
        if is_all_caps_heading && (in_statblock || !paragraphs.is_empty()) {
            break;
        }
        if (lower.starts_with("durée d'incantation") || lower.starts_with("casting time"))
            && (in_statblock || !paragraphs.is_empty())
        {
            break;
        }

        let is_dnd_stat_line = lower.starts_with("classe d'armure")
            || lower.starts_with("classe d’armure")
            || lower.starts_with("armor class")
            || lower.starts_with("points de vie")
            || lower.starts_with("hit points")
            || lower.starts_with("vitesse")
            || lower.starts_with("speed")
            || lower.starts_with("immunités")
            || lower.starts_with("immunité")
            || lower.starts_with("résistances")
            || lower.starts_with("résistance")
            || lower.starts_with("vulnérabilités")
            || lower.starts_with("vulnérabilité")
            || lower.starts_with("jets de sauvegarde")
            || lower.starts_with("saving throws")
            || lower.starts_with("compétences")
            || lower.starts_with("compétence")
            || lower.starts_with("skills")
            || lower.starts_with("sens ")
            || lower.starts_with("senses")
            || lower.starts_with("langues")
            || lower.starts_with("languages")
            || lower.starts_with("dangerosité")
            || lower.starts_with("facteur de puissance")
            || lower.starts_with("challenge")
            || is_standalone_ability_fragment(&plain);

        if is_dnd_stat_line {
            if stop_at_statblock
                && in_statblock
                && (lower.starts_with("classe d'armure")
                    || lower.starts_with("classe d’armure")
                    || lower.starts_with("armor class"))
            {
                break;
            }
            in_statblock = true;
            in_stat_continuation = true;
            in_actions = false;
            if !current.is_empty() {
                paragraphs.push(std::mem::take(&mut current));
            }
            continue;
        }

        if in_stat_continuation {
            continue;
        }

        if lower == "actions"
            || lower == "réactions"
            || lower == "reactions"
            || lower.starts_with("actions légendaires")
        {
            in_statblock = true;
            in_actions = true;
            actions_has_entry = false;
            saw_blank_after_action = false;
            if !current.is_empty() {
                paragraphs.push(std::mem::take(&mut current));
            }
            continue;
        }

        if in_actions {
            let resumes_prose = actions_has_entry
                && saw_blank_after_action
                && plain.chars().next().is_some_and(|c| c.is_lowercase())
                && !lower.contains("pour toucher")
                && !lower.contains("to hit");
            let resumes_upper_prose = actions_has_entry
                && saw_blank_after_action
                && split_statblock_entry(&plain).is_none()
                && plain.split_whitespace().count() >= 6
                && !lower.contains("pour toucher");
            if resumes_prose || resumes_upper_prose {
                in_actions = false;
                in_statblock = false;
            } else {
                actions_has_entry = true;
                saw_blank_after_action = false;
                continue;
            }
        }

        // Skip Ars Magica technical lines & D&D spell header lines.
        let is_am5_tech = lower.starts_with("characteristics:")
            || lower.starts_with("size:")
            || lower.starts_with("age:")
            || lower.starts_with("confidence score:")
            || lower.starts_with("warping score:")
            || lower.starts_with("decrepitude:")
            || lower.starts_with("virtues and flaws:")
            || lower.starts_with("virtues:")
            || lower.starts_with("flaws:")
            || lower.starts_with("personality traits:")
            || lower.starts_with("reputations:")
            || lower.starts_with("arts:")
            || lower.starts_with("abilities:")
            || lower.starts_with("equipment:")
            || lower.starts_with("spells:")
            || (raw.trim_start().starts_with('*') && plain.contains('(') && plain.contains("):"))
            || lower.starts_with("durée d'incantation")
            || lower.starts_with("portée :")
            || lower.starts_with("portée:")
            || lower.starts_with("composantes")
            || lower.starts_with("durée :")
            || lower.starts_with("durée:")
            || lower == "de";

        let is_strict_subtitle = plain.len() <= 70
            && !plain.contains('.')
            && (lower.starts_with("bête ")
                || lower.starts_with("humanoïde")
                || lower.starts_with("mort-vivant")
                || lower.starts_with("fiélon")
                || lower.starts_with("fée ")
                || lower.starts_with("dragon ")
                || lower.starts_with("créature ")
                || lower.starts_with("monstruosité")
                || lower.starts_with("aberration")
                || lower.starts_with("géant ")
                || lower.starts_with("élémentaire")
                || lower.starts_with("plante ")
                || lower.starts_with("vase ")
                || lower.starts_with("céleste"));

        if is_am5_tech || is_strict_subtitle {
            continue;
        }

        if in_statblock && split_statblock_entry(&plain).is_some() {
            // Trait entry inside statblock -> skip for narrative lore
            continue;
        }
        if in_statblock
            && plain.len() < 45
            && (plain.contains("pour toucher")
                || plain.contains("dégâts")
                || plain.contains("Perception passive"))
        {
            continue;
        }

        if current.is_empty() {
            if let Some(prev) = paragraphs.last_mut() {
                let prev_incomplete =
                    !prev.ends_with('.') && !prev.ends_with('!') && !prev.ends_with('?');
                let continues_sentence = plain
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_lowercase() || c.is_ascii_digit());
                if prev_incomplete && continues_sentence {
                    prev.push(' ');
                    prev.push_str(&plain);
                    continue;
                }
            }
            current = plain;
        } else if current.ends_with('-') {
            current.pop();
            current.push_str(&plain);
        } else {
            current.push(' ');
            current.push_str(&plain);
        }
    }

    if !current.is_empty() {
        paragraphs.push(current);
    }

    let clean_paras: Vec<String> = paragraphs
        .into_iter()
        .map(|p| p.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|p| p.len() >= 45 && !p.to_lowercase().contains("pour toucher"))
        .collect();

    let truncate_clean = |text: &str, max_chars: usize| -> String {
        let chars: Vec<char> = text.chars().collect();
        if chars.len() <= max_chars {
            return text.to_string();
        }
        let slice: String = chars[..max_chars].iter().collect();
        if let Some(dot) = slice.rfind('.') {
            if dot >= max_chars / 2 {
                return slice[..=dot].trim().to_string();
            }
        }
        if let Some(sp) = slice.rfind(' ') {
            return format!("{}…", slice[..sp].trim());
        }
        slice
    };

    let description = clean_paras
        .first()
        .map(|s| truncate_clean(s, 750))
        .unwrap_or_default();
    let background = if clean_paras.len() > 1 {
        truncate_clean(&clean_paras[1..].join("\n\n"), 1000)
    } else {
        String::new()
    };

    (description, background)
}

fn normalize_ocr_digits(token: &str) -> String {
    token
        .chars()
        .map(|c| match c {
            'O' | 'o' => '0',
            'l' | 'I' => '1',
            '•' | '·' | '–' | '—' => '-',
            other => other,
        })
        .collect()
}

fn extract_dnd_ability_pairs(text: &str) -> Vec<i64> {
    let mut scores = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut i = 0;

    while i < len {
        if chars[i] == '(' {
            let mut j = i + 1;
            while j < len && chars[j] != ')' && j - i <= 10 {
                j += 1;
            }
            if j < len && chars[j] == ')' {
                let inner_raw: String = chars[i + 1..j].iter().collect();
                let inner_compact: String = inner_raw.split_whitespace().collect();
                let inner_norm = normalize_ocr_digits(&inner_compact);
                let is_mod = (inner_norm.starts_with('+') || inner_norm.starts_with('-'))
                    && inner_norm[1..]
                        .parse::<i64>()
                        .map(|m| (-5..=12).contains(&m))
                        .unwrap_or(false);

                if is_mod {
                    // Look backward just before '(' for the ability score (1..=30).
                    let mut k = i;
                    while k > 0 && chars[k - 1].is_whitespace() {
                        k -= 1;
                    }
                    let end_num = k;
                    while k > 0 && (chars[k - 1].is_ascii_alphanumeric()) {
                        k -= 1;
                    }
                    if end_num > k {
                        let score_raw: String = chars[k..end_num].iter().collect();
                        let score_norm = normalize_ocr_digits(&score_raw);
                        if let Ok(score) = score_norm.parse::<i64>() {
                            if (1..=30).contains(&score) {
                                scores.push(score);
                                if scores.len() >= 6 {
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
        i += 1;
    }

    scores
}

fn is_dnd_size_type_line(line: &str) -> bool {
    let lower = line.to_lowercase();
    [
        "taille",
        "créature",
        "bête",
        "humanoïde",
        "mort-vivant",
        "fiélon",
        "céleste",
        "fée",
        "élémentaire",
        "plante",
        "vase",
        "géant",
        "dragon",
        "monstruosité",
        "aberration",
        "artificiel",
        "tiny",
        "small",
        "medium",
        "large",
        "huge",
        "gargantuan",
        "beast",
        "humanoid",
        "undead",
        "fiend",
        "construct",
        "monstrosity",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
}

fn is_strict_dnd_subtitle(line: &str) -> bool {
    let plain = line.replace("**", "").trim().to_string();
    if plain.is_empty() || plain.len() > 70 || plain.contains(':') || plain.contains('.') {
        return false;
    }
    let starts_upper = plain
        .chars()
        .next()
        .is_some_and(|c| c.is_alphabetic() && c.is_uppercase());
    if !starts_upper {
        return false;
    }
    let lower = plain.to_lowercase();
    [
        "bête ",
        "humanoïde",
        "mort-vivant",
        "fiélon",
        "fié/on",
        "fée ",
        "dragon ",
        "créature ",
        "monstruosité",
        "aberration",
        "géant ",
        "élémentaire",
        "plante ",
        "vase ",
        "céleste",
        "tiny ",
        "small ",
        "medium ",
        "large ",
        "huge ",
        "gargantuan ",
    ]
    .iter()
    .any(|p| lower.starts_with(p))
}

fn split_statblock_entry(text: &str) -> Option<(String, String)> {
    let trimmed = text.trim();
    let dot_pos = trimmed.find('.')?;
    if !(2..=55).contains(&dot_pos) {
        return None;
    }
    let title = trimmed[..dot_pos].trim().trim_matches('*').trim();
    let desc = trimmed[dot_pos + 1..].trim();
    if title.is_empty() || desc.is_empty() {
        return None;
    }
    let first_ch = title.chars().next()?;
    if !first_ch.is_uppercase() {
        return None;
    }
    if title.contains(':') || title.split_whitespace().count() > 7 {
        return None;
    }
    Some((title.to_string(), desc.to_string()))
}

fn strip_dnd_label_prefix(plain: &str, prefixes: &[&str]) -> Option<String> {
    let lower = plain.to_lowercase();
    for pref in prefixes {
        if lower.starts_with(pref) {
            let rest = plain[pref.len()..]
                .trim_start_matches([':', ' ', '-', '—', '–'])
                .trim();
            return Some(rest.to_string());
        }
    }
    None
}

fn is_standalone_ability_fragment(line: &str) -> bool {
    let compact = line.trim().to_uppercase();
    if matches!(
        compact.as_str(),
        "FOR" | "STR" | "DEX" | "OEX" | "CON" | "INT" | "SAG" | "WIS" | "CHA"
    ) {
        return true;
    }
    extract_dnd_ability_pairs(line).len() == 1 && line.split_whitespace().count() <= 4
}

pub fn parse_dnd_5e_stat_block(
    name: &str,
    excerpt: &str,
    schema_id: &str,
) -> Option<ExtractedStructuredPersona> {
    let raw_lines: Vec<&str> = excerpt.lines().map(str::trim).collect();
    let name_lower = name.trim().to_lowercase();
    let start_idx = raw_lines
        .iter()
        .position(|l| {
            let clean = l.replace("**", "").trim().to_lowercase();
            !name_lower.is_empty() && (clean == name_lower || clean.contains(&name_lower))
        })
        .unwrap_or(0);

    let scoped = &raw_lines[start_idx..];

    // Anchor on the first Classe d'armure / Armor Class line inside the scoped window.
    let ac_rel_idx = scoped.iter().position(|l| {
        let lower = l.replace("**", "").to_lowercase();
        lower.starts_with("classe d'armure")
            || lower.starts_with("classe d’armure")
            || lower.starts_with("armor class")
    })?;

    // Check lines before AC for creature size/type/alignment.
    let mut size_type_alignment = String::new();
    for back in (0..ac_rel_idx).rev() {
        let cand = scoped[back].replace("**", "").trim().to_string();
        if cand.is_empty() {
            continue;
        }
        if is_dnd_size_type_line(&cand) {
            size_type_alignment = cand;
        }
        break;
    }

    // Truncate block if another creature statblock starts later.
    let mut end_rel_idx = scoped.len();
    for (i, line) in scoped.iter().enumerate().skip(ac_rel_idx + 1) {
        let plain = line.replace("**", "");
        let lower = plain.to_lowercase();
        let looks_like_new_subtitle = i > ac_rel_idx + 6 && is_strict_dnd_subtitle(&plain);
        if lower.starts_with("classe d'armure")
            || lower.starts_with("classe d’armure")
            || lower.starts_with("armor class")
            || lower.starts_with("durée d'incantation")
            || lower.starts_with("casting time")
            || looks_like_new_subtitle
        {
            end_rel_idx = i;
            break;
        }
    }

    let block_lines = &scoped[ac_rel_idx..end_rel_idx];
    let block_text = block_lines.join("\n");

    let mut identity = serde_json::Map::new();
    let mut characteristics = serde_json::Map::new();
    let mut ac_text = String::new();
    let mut hp_text = String::new();
    let mut speed_text = String::new();
    let mut saving_throws = String::new();
    let mut skills = String::new();
    let mut damage_vulnerabilities = String::new();
    let mut damage_resistances = String::new();
    let mut damage_immunities = String::new();
    let mut condition_immunities = String::new();
    let mut senses = String::new();
    let mut languages = String::new();
    let mut challenge = String::new();

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum SecField {
        None,
        Saves,
        Skills,
        DmgVuln,
        DmgRes,
        DmgImm,
        CondImm,
        Senses,
        Languages,
        Challenge,
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Section {
        Header,
        Traits,
        Actions,
        Reactions,
        Legendary,
    }

    let mut section = Section::Header;
    let mut active_sec = SecField::None;
    let mut traits: Vec<serde_json::Value> = Vec::new();
    let mut actions: Vec<serde_json::Value> = Vec::new();
    let mut reactions: Vec<serde_json::Value> = Vec::new();
    let mut legendary_actions: Vec<serde_json::Value> = Vec::new();
    let mut current_entry: Option<(String, String)> = None;
    let mut ability_chunk = String::new();
    let mut saw_speed = false;
    let mut saw_empty_in_actions = false;

    let flush_entry = |sec: Section,
                       cur: &mut Option<(String, String)>,
                       traits_v: &mut Vec<serde_json::Value>,
                       actions_v: &mut Vec<serde_json::Value>,
                       reactions_v: &mut Vec<serde_json::Value>,
                       legendary_v: &mut Vec<serde_json::Value>| {
        if let Some((title, desc)) = cur.take() {
            let item = serde_json::json!({
                "name": title,
                "description": desc.trim()
            });
            match sec {
                Section::Actions => actions_v.push(item),
                Section::Reactions => reactions_v.push(item),
                Section::Legendary => legendary_v.push(item),
                Section::Traits | Section::Header => traits_v.push(item),
            }
        }
    };

    for raw in block_lines {
        let plain = raw.replace("**", "").trim().to_string();
        if plain.is_empty() {
            active_sec = SecField::None;
            if section == Section::Actions && current_entry.is_some() {
                saw_empty_in_actions = true;
            }
            if matches!(
                section,
                Section::Traits | Section::Actions | Section::Reactions | Section::Legendary
            ) {
                flush_entry(
                    section,
                    &mut current_entry,
                    &mut traits,
                    &mut actions,
                    &mut reactions,
                    &mut legendary_actions,
                );
            }
            continue;
        }

        let lower = plain.to_lowercase();

        if lower == "actions" {
            flush_entry(
                section,
                &mut current_entry,
                &mut traits,
                &mut actions,
                &mut reactions,
                &mut legendary_actions,
            );
            section = Section::Actions;
            active_sec = SecField::None;
            saw_empty_in_actions = false;
            continue;
        }
        if lower == "réactions" || lower == "reactions" {
            flush_entry(
                section,
                &mut current_entry,
                &mut traits,
                &mut actions,
                &mut reactions,
                &mut legendary_actions,
            );
            section = Section::Reactions;
            active_sec = SecField::None;
            continue;
        }
        if lower.starts_with("actions légendaires") || lower.starts_with("legendary actions") {
            flush_entry(
                section,
                &mut current_entry,
                &mut traits,
                &mut actions,
                &mut reactions,
                &mut legendary_actions,
            );
            section = Section::Legendary;
            active_sec = SecField::None;
            continue;
        }

        if section == Section::Header {
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &["classe d'armure", "classe d’armure", "armor class"],
            ) {
                let first_tok = val.split_whitespace().next().unwrap_or("");
                let cleaned_ac = if matches!(first_tok, "IO" | "I0" | "l0" | "lO") {
                    val.replacen(first_tok, "10", 1)
                } else {
                    val.clone()
                };
                ac_text = cleaned_ac.clone();
                if let Some(num) = normalize_ocr_digits(&cleaned_ac)
                    .split_whitespace()
                    .find_map(|w| {
                        w.trim_matches(|c: char| !c.is_ascii_digit())
                            .parse::<i64>()
                            .ok()
                    })
                {
                    identity.insert("armor_class".into(), serde_json::json!(num));
                }
                active_sec = SecField::None;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["points de vie", "hit points"]) {
                hp_text = val.clone();
                if let (Some(lp), Some(rp)) = (val.find('('), val.find(')')) {
                    if rp > lp {
                        identity
                            .insert("hit_dice".into(), serde_json::json!(val[lp + 1..rp].trim()));
                    }
                }
                active_sec = SecField::None;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["vitesse", "speed"]) {
                speed_text = val.clone();
                identity.insert("speed".into(), serde_json::json!(val));
                saw_speed = true;
                active_sec = SecField::None;
                continue;
            }
            if let Some(val) =
                strip_dnd_label_prefix(&plain, &["jets de sauvegarde", "saving throws"])
            {
                saving_throws = val;
                active_sec = SecField::Saves;
                continue;
            }
            if let Some(val) =
                strip_dnd_label_prefix(&plain, &["compétences", "compétence", "skills"])
            {
                skills = val;
                active_sec = SecField::Skills;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "vulnérabilités aux dégâts",
                    "vulnérabilités contre les dégâts",
                    "vulnérabilité aux dégâts",
                    "damage vulnerabilities",
                ],
            ) {
                damage_vulnerabilities = val;
                active_sec = SecField::DmgVuln;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "résistances aux dégâts",
                    "résistances contre les dégâts",
                    "résistance aux dégâts",
                    "damage resistances",
                ],
            ) {
                damage_resistances = val;
                active_sec = SecField::DmgRes;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "immunités aux dégâts",
                    "immunités contre les dégâts",
                    "immunité aux dégâts",
                    "damage immunities",
                ],
            ) {
                damage_immunities = val;
                active_sec = SecField::DmgImm;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &[
                    "immunités aux états",
                    "immunités contre les états",
                    "immunité aux états",
                    "condition immunities",
                ],
            ) {
                condition_immunities = val;
                active_sec = SecField::CondImm;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["sens", "senses"]) {
                senses = val;
                active_sec = SecField::Senses;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(&plain, &["langues", "langue", "languages"]) {
                languages = if val.is_empty() || val == "-" || val == "—" {
                    "—".to_string()
                } else {
                    val
                };
                active_sec = SecField::Languages;
                continue;
            }
            if let Some(val) = strip_dnd_label_prefix(
                &plain,
                &["facteur de puissance", "dangerosité", "challenge"],
            ) {
                challenge = val;
                active_sec = SecField::Challenge;
                continue;
            }

            if saw_speed && is_standalone_ability_fragment(&plain) {
                ability_chunk.push(' ');
                ability_chunk.push_str(&plain);
                continue;
            }

            if active_sec != SecField::None {
                let target = match active_sec {
                    SecField::Saves => &mut saving_throws,
                    SecField::Skills => &mut skills,
                    SecField::DmgVuln => &mut damage_vulnerabilities,
                    SecField::DmgRes => &mut damage_resistances,
                    SecField::DmgImm => &mut damage_immunities,
                    SecField::CondImm => &mut condition_immunities,
                    SecField::Senses => &mut senses,
                    SecField::Languages => &mut languages,
                    SecField::Challenge => &mut challenge,
                    SecField::None => unreachable!(),
                };
                if split_statblock_entry(&plain).is_none() {
                    if !target.is_empty() {
                        target.push(' ');
                    }
                    target.push_str(&plain);
                    continue;
                }
            }

            if let Some((t_name, t_desc)) = split_statblock_entry(&plain) {
                section = Section::Traits;
                active_sec = SecField::None;
                current_entry = Some((t_name, t_desc));
                continue;
            }

            if saw_speed {
                ability_chunk.push(' ');
                ability_chunk.push_str(&plain);
            }
        } else {
            // Stop Actions/Reactions/Legendary if a standalone uppercase section heading appears.
            let is_new_all_caps_section = plain.len() >= 4
                && plain.len() <= 55
                && plain.chars().any(|c| c.is_alphabetic())
                && !plain.chars().any(|c| c.is_lowercase());
            if is_new_all_caps_section {
                flush_entry(
                    section,
                    &mut current_entry,
                    &mut traits,
                    &mut actions,
                    &mut reactions,
                    &mut legendary_actions,
                );
                break;
            }

            // Stop Actions if prose paragraph clearly outside statblock appears (e.g. spell description).
            if section == Section::Actions && saw_empty_in_actions {
                if let Some(first_c) = plain.chars().next() {
                    if first_c.is_lowercase() {
                        flush_entry(
                            section,
                            &mut current_entry,
                            &mut traits,
                            &mut actions,
                            &mut reactions,
                            &mut legendary_actions,
                        );
                        break;
                    }
                }
            }

            if let Some((e_name, e_desc)) = split_statblock_entry(&plain) {
                flush_entry(
                    section,
                    &mut current_entry,
                    &mut traits,
                    &mut actions,
                    &mut reactions,
                    &mut legendary_actions,
                );
                current_entry = Some((e_name, e_desc));
            } else if let Some((_, ref mut desc)) = current_entry {
                desc.push(' ');
                desc.push_str(&plain);
            } else if section == Section::Actions {
                // Stop if we hit narrative spell text after actions ended.
                break;
            }
        }
    }

    flush_entry(
        section,
        &mut current_entry,
        &mut traits,
        &mut actions,
        &mut reactions,
        &mut legendary_actions,
    );

    // Extract the 6 ability scores (`FOR DEX CON INT SAG CHA`) cleanly.
    let keys = [
        ("str", "Force"),
        ("dex", "Dextérité"),
        ("con", "Constitution"),
        ("int", "Intelligence"),
        ("wis", "Sagesse"),
        ("cha", "Charisme"),
    ];

    let mut abilities_map = serde_json::Map::new();
    let mut pairs = extract_dnd_ability_pairs(&ability_chunk);
    if pairs.len() < 6 {
        let header_slice = block_text.split("\nACTIONS").next().unwrap_or(&block_text);
        let fallback_pairs = extract_dnd_ability_pairs(header_slice);
        if fallback_pairs.len() > pairs.len() {
            pairs = fallback_pairs;
        }
    }

    if pairs.len() >= 6 {
        for ((short_k, full_k), score) in keys.iter().zip(pairs.iter()) {
            abilities_map.insert((*short_k).into(), serde_json::json!(score));
            characteristics.insert((*full_k).into(), serde_json::json!(score));
        }
    } else {
        // Explicit label-to-score mapping (same line or next line) when < 6 pairs were extracted so missing FOR doesn't shift DEX..CHA.
        for (li, raw) in block_lines.iter().enumerate() {
            let plain = raw.replace("**", "");
            let trimmed = plain.trim();
            let mapped_line = match trimmed.trim_matches(':').to_uppercase().as_str() {
                "FOR" | "STR" => Some(("str", "Force")),
                "DEX" | "OEX" => Some(("dex", "Dextérité")),
                "CON" => Some(("con", "Constitution")),
                "INT" => Some(("int", "Intelligence")),
                "SAG" | "WIS" => Some(("wis", "Sagesse")),
                "CHA" => Some(("cha", "Charisme")),
                _ => None,
            };
            if let Some((sk, fk)) = mapped_line {
                if !abilities_map.contains_key(sk) {
                    if let Some(next_line) = block_lines.get(li + 1) {
                        if let Some(score) = extract_dnd_ability_pairs(next_line).into_iter().next()
                        {
                            abilities_map.insert(sk.into(), serde_json::json!(score));
                            characteristics.insert(fk.into(), serde_json::json!(score));
                            continue;
                        }
                    }
                }
            }
            let tokens: Vec<&str> = plain.split_whitespace().collect();
            for (ti, tok) in tokens.iter().enumerate() {
                let mapped = match tok.trim_matches(':').to_uppercase().as_str() {
                    "FOR" | "STR" => Some(("str", "Force")),
                    "DEX" | "OEX" => Some(("dex", "Dextérité")),
                    "CON" => Some(("con", "Constitution")),
                    "INT" => Some(("int", "Intelligence")),
                    "SAG" | "WIS" => Some(("wis", "Sagesse")),
                    "CHA" => Some(("cha", "Charisme")),
                    _ => None,
                };
                if let Some((sk, fk)) = mapped {
                    if !abilities_map.contains_key(sk) {
                        if let Some(next_tok) = tokens.get(ti + 1) {
                            let norm = normalize_ocr_digits(
                                next_tok.trim_matches(|c: char| !c.is_ascii_alphanumeric()),
                            );
                            if let Ok(score) = norm.parse::<i64>() {
                                if (1..=30).contains(&score) {
                                    abilities_map.insert(sk.into(), serde_json::json!(score));
                                    characteristics.insert(fk.into(), serde_json::json!(score));
                                }
                            }
                        }
                    }
                }
            }
        }
        if abilities_map.is_empty() && !pairs.is_empty() {
            for ((short_k, full_k), score) in keys.iter().zip(pairs.iter()) {
                abilities_map.insert((*short_k).into(), serde_json::json!(score));
                characteristics.insert((*full_k).into(), serde_json::json!(score));
            }
        }
    }

    if identity.is_empty() && characteristics.is_empty() {
        return None;
    }

    let system_label = if schema_id == "dnd_5e_2024" {
        "D&D 5e (Édition 2024)"
    } else {
        "D&D 5e (Édition 2014)"
    };
    let archetype_str = if size_type_alignment.is_empty() {
        "PNJ / Créature D&D 5e".to_string()
    } else {
        size_type_alignment.clone()
    };
    let bio_parts: Vec<String> = [
        (!hp_text.is_empty()).then(|| format!("PV {}", hp_text)),
        (!challenge.is_empty()).then(|| format!("FP {}", challenge)),
    ]
    .into_iter()
    .flatten()
    .collect();
    let bio = if bio_parts.is_empty() {
        format!("Statblock {} extrait pour {}.", system_label, name)
    } else {
        bio_parts.join(" • ")
    };
    let (extracted_desc, extracted_bg) = extract_narrative_lore(excerpt, name, true);

    Some(ExtractedStructuredPersona {
        name: name.to_string(),
        archetype: archetype_str,
        theater_system: system_label.to_string(),
        bio,
        sheet_data: serde_json::json!({
            "persona_category": "creature",
            "description": extracted_desc,
            "background": extracted_bg,
            "identity": identity,
            "characteristics": characteristics,
            "statblock": {
                "size_type_alignment": size_type_alignment,
                "ac_text": ac_text,
                "hp_text": hp_text,
                "speed_text": speed_text,
                "abilities": abilities_map,
                "saving_throws": saving_throws,
                "skills": skills,
                "damage_vulnerabilities": damage_vulnerabilities,
                "damage_resistances": damage_resistances,
                "damage_immunities": damage_immunities,
                "condition_immunities": condition_immunities,
                "senses": senses,
                "languages": languages,
                "challenge": challenge,
                "traits": traits,
                "actions": actions,
                "reactions": reactions,
                "legendary_actions": legendary_actions,
            }
        }),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sr6_scanner_archetypes_contacts_creatures_and_noise_rejection() {
        let sample = "[[PAGE 85]]\nADEPTE // ARCHÉTYPES\nAdepte\nCON\nAGI\nRÉA\nFOR\nVOL\nLOG\nINT\nCHA\nStyle de vie : Bas, Nuyens : 1005\n[[PAGE 94]]\nMÉTATYPE : NAIN\nCON\nAGI\nRÉA\nFOR\nVOL\nLOG\nINT\nCHA\nATO\nRÉS\nESS\nPlein air 2 (Orientation +2)\nDÉPLACEMENT\nMAJ 1, MIN 2\nARCHÉTYPES // TECHNOMANCIEN\n[[PAGE 214]]\nBrute d’Humanis\nProfessionnalisme : 2\nCON\nAGI\nRÉA\nFOR\nVOL\nLOG\nINT\nCHA\n[[PAGE 222]]\nOPPOSITION // CRÉATURES\nBARGHEST\nCON\nAGI\nRÉA\nFOR\nVOL\nLOG\nINT\nCHA\n[[PAGE 249]]\nM. Johnson\nUtilisations\u{202f}: shadowruns, informations liées au boulot\nC A R F V L I C ESS\n";
        let hits = scan_text_for_character_hits(sample, "shadowrun_6e");
        assert!(hits
            .iter()
            .any(|h| h.name == "Adepte" && h.category == "archetype" && h.page == Some(85)));
        assert!(hits
            .iter()
            .any(|h| h.name == "Technomancien" && h.category == "archetype" && h.page == Some(94)));
        assert!(hits
            .iter()
            .any(|h| h.name == "Brute d’Humanis" && h.category == "npc" && h.page == Some(214)));
        assert!(hits
            .iter()
            .any(|h| h.name == "BARGHEST" && h.category == "creature" && h.page == Some(222)));
        assert!(hits
            .iter()
            .any(|h| h.name == "M. Johnson" && h.category == "contact" && h.page == Some(249)));
        assert!(!hits.iter().any(|h| h.name.contains("MAJ 1")
            || h.name == "DÉPLACEMENT"
            || h.name.contains("Plein air 2")));
    }
}
