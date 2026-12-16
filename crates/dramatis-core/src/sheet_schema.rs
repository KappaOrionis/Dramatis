use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetField {
    pub key: String,
    pub label: String,
    pub kind: String, // "text" | "number"
    #[serde(default)]
    pub min: Option<i64>,
    #[serde(default)]
    pub max: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetColumn {
    pub key: String,
    pub label: String,
    pub kind: String, // "text" | "number"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetHealthLevel {
    pub id: String,
    pub label: String,
    pub penalty: i64,
    pub boxes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SheetSection {
    Identity {
        id: String,
        title: String,
        fields: Vec<SheetField>,
    },
    ScoreGrid {
        id: String,
        title: String,
        fields: Vec<SheetField>,
    },
    List {
        id: String,
        title: String,
        columns: Vec<SheetColumn>,
    },
    Health {
        id: String,
        title: String,
        wound_levels: Vec<SheetHealthLevel>,
        fatigue_levels: Vec<SheetHealthLevel>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SheetSchema {
    pub system_id: String,
    pub display_name: String,
    pub sections: Vec<SheetSection>,
}

/// Canonical Ars Magica 5th Edition character sheet template.
pub fn ars_magica_5e_schema() -> SheetSchema {
    SheetSchema {
        system_id: "ars_magica_5e".to_string(),
        display_name: "Ars Magica 5e Édition".to_string(),
        sections: vec![
            SheetSection::Identity {
                id: "identity".to_string(),
                title: "Identité Hermétique".to_string(),
                fields: vec![
                    SheetField {
                        key: "house".into(),
                        label: "Maison / Ordre".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "covenant".into(),
                        label: "Alliance".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "age".into(),
                        label: "Âge réel".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(500),
                    },
                    SheetField {
                        key: "apparent_age".into(),
                        label: "Âge apparent".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(200),
                    },
                    SheetField {
                        key: "confidence_score".into(),
                        label: "Score de Confiance".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(10),
                    },
                    SheetField {
                        key: "confidence_points".into(),
                        label: "Points de Confiance".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(50),
                    },
                    SheetField {
                        key: "decrepitude".into(),
                        label: "Décrépitude".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(10),
                    },
                    SheetField {
                        key: "warping".into(),
                        label: "Distorsion (Warping)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(20),
                    },
                    SheetField {
                        key: "sigil".into(),
                        label: "Sceau du Mage".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "characteristics".to_string(),
                title: "Caractéristiques (8)".to_string(),
                fields: vec![
                    SheetField {
                        key: "Intelligence".into(),
                        label: "Intelligence (Int)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                    SheetField {
                        key: "Perception".into(),
                        label: "Perception (Per)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                    SheetField {
                        key: "Force".into(),
                        label: "Force (For)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                    SheetField {
                        key: "Endurance".into(),
                        label: "Endurance (End)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                    SheetField {
                        key: "Présence".into(),
                        label: "Présence (Pré)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                    SheetField {
                        key: "Communication".into(),
                        label: "Communication (Com)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                    SheetField {
                        key: "Dextérité".into(),
                        label: "Dextérité (Dex)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                    SheetField {
                        key: "Vivacité".into(),
                        label: "Vivacité (Viv)".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(5),
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "techniques".to_string(),
                title: "Techniques Hermétiques (5)".to_string(),
                fields: vec![
                    SheetField {
                        key: "Creo".into(),
                        label: "Creo (Cr)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Intellego".into(),
                        label: "Intellego (In)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Muto".into(),
                        label: "Muto (Mu)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Perdo".into(),
                        label: "Perdo (Pe)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Rego".into(),
                        label: "Rego (Re)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "forms".to_string(),
                title: "Formes Hermétiques (10)".to_string(),
                fields: vec![
                    SheetField {
                        key: "Animal".into(),
                        label: "Animal (An)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Aquam".into(),
                        label: "Aquam (Aq)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Auram".into(),
                        label: "Auram (Au)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Corpus".into(),
                        label: "Corpus (Co)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Herbam".into(),
                        label: "Herbam (He)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Ignem".into(),
                        label: "Ignem (Ig)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Imaginem".into(),
                        label: "Imaginem (Im)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Mentem".into(),
                        label: "Mentem (Me)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Terram".into(),
                        label: "Terram (Te)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                    SheetField {
                        key: "Vim".into(),
                        label: "Vim (Vi)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(60),
                    },
                ],
            },
            SheetSection::List {
                id: "abilities".to_string(),
                title: "Compétences & Spécialités".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Compétence".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "specialty".into(),
                        label: "Spécialité".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "score".into(),
                        label: "Score".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "xp".into(),
                        label: "XP".into(),
                        kind: "number".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "virtues_flaws".to_string(),
                title: "Vertus & Vices".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Nom".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "kind".into(),
                        label: "Type (Vertu / Vice)".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "cost".into(),
                        label: "Coût".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Effet".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "spells".to_string(),
                title: "Grimoire & Sorts".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Sort".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "art".into(),
                        label: "Tech / Forme".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "level".into(),
                        label: "Niveau".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "range_duration_target".into(),
                        label: "P / D / C".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "mastery".into(),
                        label: "Maîtrise".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Notes".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "traits_reputations".to_string(),
                title: "Traits de Personnalité & Réputations".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Trait / Réputation".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "score".into(),
                        label: "Score".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "kind".into(),
                        label: "Catégorie".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::Health {
                id: "health".to_string(),
                title: "Blessures & Fatigue".to_string(),
                wound_levels: vec![
                    SheetHealthLevel {
                        id: "light".into(),
                        label: "Légère (-1)".into(),
                        penalty: -1,
                        boxes: 5,
                    },
                    SheetHealthLevel {
                        id: "medium".into(),
                        label: "Moyenne (-3)".into(),
                        penalty: -3,
                        boxes: 3,
                    },
                    SheetHealthLevel {
                        id: "heavy".into(),
                        label: "Grave (-5)".into(),
                        penalty: -5,
                        boxes: 2,
                    },
                    SheetHealthLevel {
                        id: "incap".into(),
                        label: "Incapacité".into(),
                        penalty: -99,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "dead".into(),
                        label: "Mort".into(),
                        penalty: -999,
                        boxes: 1,
                    },
                ],
                fatigue_levels: vec![
                    SheetHealthLevel {
                        id: "fresh".into(),
                        label: "Frais (0)".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "winded".into(),
                        label: "Essoufflé (0)".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "weary".into(),
                        label: "Fatigué (-1)".into(),
                        penalty: -1,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "tired".into(),
                        label: "Épuisé (-3)".into(),
                        penalty: -3,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "dazed".into(),
                        label: "Exténué (-5)".into(),
                        penalty: -5,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "unconscious".into(),
                        label: "Inconscient".into(),
                        penalty: -99,
                        boxes: 1,
                    },
                ],
            },
        ],
    }
}

/// Canonical D&D 5e (2014 Edition) character sheet template.
pub fn dnd_5e_2014_schema() -> SheetSchema {
    SheetSchema {
        system_id: "dnd_5e_2014".to_string(),
        display_name: "D&D 5e (Édition 2014)".to_string(),
        sections: vec![
            SheetSection::Identity {
                id: "identity".to_string(),
                title: "Identité & Défense (2014)".to_string(),
                fields: vec![
                    SheetField {
                        key: "class_level".into(),
                        label: "Classe & Niveau".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "race".into(),
                        label: "Race".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "background".into(),
                        label: "Historique".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "alignment".into(),
                        label: "Alignement".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "armor_class".into(),
                        label: "Classe d'Armure (CA)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(40),
                    },
                    SheetField {
                        key: "initiative".into(),
                        label: "Initiative".into(),
                        kind: "number".into(),
                        min: Some(-10),
                        max: Some(30),
                    },
                    SheetField {
                        key: "speed".into(),
                        label: "Vitesse (m / ft)".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "proficiency_bonus".into(),
                        label: "Bonus de Maîtrise".into(),
                        kind: "number".into(),
                        min: Some(2),
                        max: Some(9),
                    },
                    SheetField {
                        key: "hit_dice".into(),
                        label: "Dés de Vie".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "characteristics".to_string(),
                title: "Caractéristiques (6)".to_string(),
                fields: vec![
                    SheetField {
                        key: "Force".into(),
                        label: "Force (FOR)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Dextérité".into(),
                        label: "Dextérité (DEX)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Constitution".into(),
                        label: "Constitution (CON)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Intelligence".into(),
                        label: "Intelligence (INT)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Sagesse".into(),
                        label: "Sagesse (SAG)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Charisme".into(),
                        label: "Charisme (CHA)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "saving_throws".to_string(),
                title: "Jets de Sauvegarde".to_string(),
                fields: vec![
                    SheetField {
                        key: "save_str".into(),
                        label: "Svg. Force".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_dex".into(),
                        label: "Svg. Dextérité".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_con".into(),
                        label: "Svg. Constitution".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_int".into(),
                        label: "Svg. Intelligence".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_wis".into(),
                        label: "Svg. Sagesse".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_cha".into(),
                        label: "Svg. Charisme".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                ],
            },
            SheetSection::List {
                id: "skills".to_string(),
                title: "Compétences".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Compétence".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "ability".into(),
                        label: "Carac.".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "bonus".into(),
                        label: "Bonus".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "proficient".into(),
                        label: "Maîtrise / Expertise".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "attacks_spells".to_string(),
                title: "Attaques & Incantations".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Nom / Sort".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "level".into(),
                        label: "Niv.".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "attack_dc".into(),
                        label: "Toucher / DD".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "damage".into(),
                        label: "Dégâts / Effet".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "features_traits".to_string(),
                title: "Aptitudes, Dons & Traits".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Aptitude / Don".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "source".into(),
                        label: "Origine (Classe/Race)".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Description".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "equipment".to_string(),
                title: "Équipement & Trésor".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Objet".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "qty".into(),
                        label: "Qté".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Propriétés / PO".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::Health {
                id: "health".to_string(),
                title: "Points de Vie & Jets contre la Mort".to_string(),
                wound_levels: vec![
                    SheetHealthLevel {
                        id: "hp_lost".into(),
                        label: "Dégâts subis (PV perdus)".into(),
                        penalty: 0,
                        boxes: 100,
                    },
                    SheetHealthLevel {
                        id: "death_success".into(),
                        label: "Sauvegardes Mort (Succès)".into(),
                        penalty: 0,
                        boxes: 3,
                    },
                    SheetHealthLevel {
                        id: "death_fail".into(),
                        label: "Sauvegardes Mort (Échecs)".into(),
                        penalty: -99,
                        boxes: 3,
                    },
                ],
                fatigue_levels: vec![
                    SheetHealthLevel {
                        id: "exh_0".into(),
                        label: "Reposé (0)".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_1".into(),
                        label: "Épuisement 1 (Désav. tests)".into(),
                        penalty: -1,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_2".into(),
                        label: "Épuisement 2 (Vitesse /2)".into(),
                        penalty: -2,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_3".into(),
                        label: "Épuisement 3 (Désav. att./svg)".into(),
                        penalty: -3,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_4".into(),
                        label: "Épuisement 4 (PV max /2)".into(),
                        penalty: -4,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_5".into(),
                        label: "Épuisement 5 (Vitesse 0)".into(),
                        penalty: -5,
                        boxes: 1,
                    },
                ],
            },
        ],
    }
}

/// Canonical D&D 5e (2024 Revised Edition) character sheet template.
pub fn dnd_5e_2024_schema() -> SheetSchema {
    SheetSchema {
        system_id: "dnd_5e_2024".to_string(),
        display_name: "D&D 5e (Édition 2024)".to_string(),
        sections: vec![
            SheetSection::Identity {
                id: "identity".to_string(),
                title: "Identité & Défense (2024)".to_string(),
                fields: vec![
                    SheetField {
                        key: "class_level".into(),
                        label: "Classe & Niveau".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "species".into(),
                        label: "Espèce (Species)".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "background_origin".into(),
                        label: "Historique & Don d'Origine".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "alignment".into(),
                        label: "Alignement".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "armor_class".into(),
                        label: "Classe d'Armure (CA)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(40),
                    },
                    SheetField {
                        key: "initiative".into(),
                        label: "Initiative".into(),
                        kind: "number".into(),
                        min: Some(-10),
                        max: Some(30),
                    },
                    SheetField {
                        key: "speed".into(),
                        label: "Vitesse".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "proficiency_bonus".into(),
                        label: "Bonus de Maîtrise".into(),
                        kind: "number".into(),
                        min: Some(2),
                        max: Some(9),
                    },
                    SheetField {
                        key: "hit_dice".into(),
                        label: "Dés de Vie".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "heroic_inspiration".into(),
                        label: "Inspiration Héroïque".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(5),
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "characteristics".to_string(),
                title: "Caractéristiques (6)".to_string(),
                fields: vec![
                    SheetField {
                        key: "Force".into(),
                        label: "Force (FOR)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Dextérité".into(),
                        label: "Dextérité (DEX)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Constitution".into(),
                        label: "Constitution (CON)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Intelligence".into(),
                        label: "Intelligence (INT)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Sagesse".into(),
                        label: "Sagesse (SAG)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                    SheetField {
                        key: "Charisme".into(),
                        label: "Charisme (CHA)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(30),
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "saving_throws".to_string(),
                title: "Jets de Sauvegarde".to_string(),
                fields: vec![
                    SheetField {
                        key: "save_str".into(),
                        label: "Svg. Force".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_dex".into(),
                        label: "Svg. Dextérité".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_con".into(),
                        label: "Svg. Constitution".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_int".into(),
                        label: "Svg. Intelligence".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_wis".into(),
                        label: "Svg. Sagesse".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                    SheetField {
                        key: "save_cha".into(),
                        label: "Svg. Charisme".into(),
                        kind: "number".into(),
                        min: Some(-5),
                        max: Some(20),
                    },
                ],
            },
            SheetSection::List {
                id: "weapon_masteries".to_string(),
                title: "Maîtrises d'Armes (Weapon Mastery) & Attaques".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "weapon".into(),
                        label: "Arme / Attaque".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "mastery".into(),
                        label: "Propriété de Maîtrise".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "attack_bonus".into(),
                        label: "Bonus Toucher".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "damage".into(),
                        label: "Dégâts".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "skills".to_string(),
                title: "Compétences".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Compétence".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "ability".into(),
                        label: "Carac.".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "bonus".into(),
                        label: "Bonus".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "proficient".into(),
                        label: "Maîtrise / Expertise".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "spells".to_string(),
                title: "Sorts & Emplacements".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Sort".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "level".into(),
                        label: "Cercle".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "casting".into(),
                        label: "Action / Portée".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Effet / Concentration".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "feats_features".to_string(),
                title: "Dons (Origine, Général, Épique) & Aptitudes".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Don / Aptitude".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "category".into(),
                        label: "Catégorie".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Effet".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "equipment".to_string(),
                title: "Équipement & Trésor".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Objet".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "qty".into(),
                        label: "Qté".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Notes / PO".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::Health {
                id: "health".to_string(),
                title: "Points de Vie & Épuisement (Règle 2024)".to_string(),
                wound_levels: vec![
                    SheetHealthLevel {
                        id: "hp_lost".into(),
                        label: "Dégâts subis (PV perdus)".into(),
                        penalty: 0,
                        boxes: 100,
                    },
                    SheetHealthLevel {
                        id: "death_success".into(),
                        label: "Sauvegardes Mort (Succès)".into(),
                        penalty: 0,
                        boxes: 3,
                    },
                    SheetHealthLevel {
                        id: "death_fail".into(),
                        label: "Sauvegardes Mort (Échecs)".into(),
                        penalty: -99,
                        boxes: 3,
                    },
                ],
                fatigue_levels: vec![
                    SheetHealthLevel {
                        id: "exh_0".into(),
                        label: "Reposé (0)".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_1".into(),
                        label: "Épuisement 1 (-2 d20 / -1.5m)".into(),
                        penalty: -2,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_2".into(),
                        label: "Épuisement 2 (-4 d20 / -3m)".into(),
                        penalty: -4,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_3".into(),
                        label: "Épuisement 3 (-6 d20 / -4.5m)".into(),
                        penalty: -6,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_4".into(),
                        label: "Épuisement 4 (-8 d20 / -6m)".into(),
                        penalty: -8,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "exh_5".into(),
                        label: "Épuisement 5 (-10 d20 / -7.5m)".into(),
                        penalty: -10,
                        boxes: 1,
                    },
                ],
            },
        ],
    }
}

/// Canonical Shadowrun 6th World character sheet template.
pub fn shadowrun_6e_schema() -> SheetSchema {
    SheetSchema {
        system_id: "shadowrun_6e".to_string(),
        display_name: "Shadowrun 6e Édition".to_string(),
        sections: vec![
            SheetSection::Identity {
                id: "identity".to_string(),
                title: "Profil du Runner (SR6)".to_string(),
                fields: vec![
                    SheetField {
                        key: "metatype".into(),
                        label: "Métatype".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "archetype".into(),
                        label: "Archétype / Rôle".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "essence".into(),
                        label: "Essence (×100)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(600),
                    },
                    SheetField {
                        key: "karma".into(),
                        label: "Karma".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(5000),
                    },
                    SheetField {
                        key: "nuyen".into(),
                        label: "Nuyens (¥)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(10000000),
                    },
                    SheetField {
                        key: "defense_rating".into(),
                        label: "Indice de Défense (ID)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(30),
                    },
                    SheetField {
                        key: "attack_rating".into(),
                        label: "Indice d'Attaque (IA)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(30),
                    },
                    SheetField {
                        key: "initiative".into(),
                        label: "Initiative".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "reputation".into(),
                        label: "Notoriété / Réputation".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "attributes".to_string(),
                title: "Attributs Principaux (8)".to_string(),
                fields: vec![
                    SheetField {
                        key: "Constitution".into(),
                        label: "Constitution (CON)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Agilité".into(),
                        label: "Agilité (AGI)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Réaction".into(),
                        label: "Réaction (RÉA)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Force".into(),
                        label: "Force (FOR)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Volonté".into(),
                        label: "Volonté (VOL)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Logique".into(),
                        label: "Logique (LOG)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Intuition".into(),
                        label: "Intuition (INT)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Charisme".into(),
                        label: "Charisme (CHA)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "special_attributes".to_string(),
                title: "Attributs Spéciaux".to_string(),
                fields: vec![
                    SheetField {
                        key: "Chance".into(),
                        label: "Chance (Edge)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(10),
                    },
                    SheetField {
                        key: "Magie".into(),
                        label: "Magie (MAG)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Résonance".into(),
                        label: "Résonance (RÉS)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(15),
                    },
                ],
            },
            SheetSection::List {
                id: "skills".to_string(),
                title: "Compétences & Spécialisations".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Compétence".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "rank".into(),
                        label: "Rang".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "specialization".into(),
                        label: "Spécialisation / Expertise".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "qualities".to_string(),
                title: "Qualités (Positives & Négatives)".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Qualité".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "kind".into(),
                        label: "Type".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "karma_cost".into(),
                        label: "Karma".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Effet".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "weapons".to_string(),
                title: "Armes & Combat".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Arme".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "dv".into(),
                        label: "VD".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "ar".into(),
                        label: "IA (Portées)".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "mode_ammo".into(),
                        label: "Modes / Munitions".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "augmentations".to_string(),
                title: "Augmentations (Cyberware / Bioware)".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Implant".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "grade".into(),
                        label: "Qualité".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "essence_cost".into(),
                        label: "Coût Essence".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Bonus".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "magic_matrix".to_string(),
                title: "Sorts, Programmes Matrice & Formes Complexes".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Nom".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "category".into(),
                        label: "Type / École".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "drain".into(),
                        label: "Drain / Affadissement".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Effet".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "contacts_gear".to_string(),
                title: "Contacts & Équipement".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Contact / Équipement".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "rating".into(),
                        label: "Loyauté / Influence".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Notes".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::Health {
                id: "health".to_string(),
                title: "Moniteurs de Dégâts (SR6)".to_string(),
                wound_levels: vec![
                    SheetHealthLevel {
                        id: "physical".into(),
                        label: "Moniteur Physique".into(),
                        penalty: -1,
                        boxes: 12,
                    },
                    SheetHealthLevel {
                        id: "stun".into(),
                        label: "Moniteur Étourdissant".into(),
                        penalty: -1,
                        boxes: 12,
                    },
                    SheetHealthLevel {
                        id: "overflow".into(),
                        label: "Surplus (Overflow)".into(),
                        penalty: -99,
                        boxes: 6,
                    },
                    SheetHealthLevel {
                        id: "matrix".into(),
                        label: "Moniteur Matriciel".into(),
                        penalty: -1,
                        boxes: 12,
                    },
                ],
                fatigue_levels: vec![
                    SheetHealthLevel {
                        id: "edge_0".into(),
                        label: "0 Edge".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "edge_1".into(),
                        label: "1 Edge".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "edge_2".into(),
                        label: "2 Edge".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "edge_3".into(),
                        label: "3 Edge".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "edge_5".into(),
                        label: "5+ Edge".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                ],
            },
        ],
    }
}

/// Canonical Shadowrun: Anarchy character sheet template.
pub fn shadowrun_anarchy_schema() -> SheetSchema {
    SheetSchema {
        system_id: "shadowrun_anarchy".to_string(),
        display_name: "Shadowrun : Anarchy".to_string(),
        sections: vec![
            SheetSection::Identity {
                id: "identity".to_string(),
                title: "Identité Anarchy".to_string(),
                fields: vec![
                    SheetField {
                        key: "metatype".into(),
                        label: "Métatype".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "concept".into(),
                        label: "Concept / Archétype".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "keywords".into(),
                        label: "Mots-Clés".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "karma".into(),
                        label: "Karma".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(1000),
                    },
                    SheetField {
                        key: "nuyen".into(),
                        label: "Nuyens (¥)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(5000000),
                    },
                    SheetField {
                        key: "armor".into(),
                        label: "Points d'Armure".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(30),
                    },
                    SheetField {
                        key: "essence".into(),
                        label: "Essence (×100)".into(),
                        kind: "number".into(),
                        min: Some(0),
                        max: Some(600),
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "attributes".to_string(),
                title: "Attributs Anarchy (6)".to_string(),
                fields: vec![
                    SheetField {
                        key: "Force".into(),
                        label: "Force".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Agilité".into(),
                        label: "Agilité".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Volonté".into(),
                        label: "Volonté".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Logique".into(),
                        label: "Logique".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Charisme".into(),
                        label: "Charisme".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(15),
                    },
                    SheetField {
                        key: "Chance".into(),
                        label: "Chance (Plot Points)".into(),
                        kind: "number".into(),
                        min: Some(1),
                        max: Some(10),
                    },
                ],
            },
            SheetSection::List {
                id: "skills".to_string(),
                title: "Compétences & Spécialités".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Compétence".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "attribute".into(),
                        label: "Attribut lié".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "rank".into(),
                        label: "Rang".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "specialty".into(),
                        label: "Spécialisation (+2)".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "shadow_amps".to_string(),
                title: "Atouts (Shadow Amps)".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Atout".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "level".into(),
                        label: "Niveau".into(),
                        kind: "number".into(),
                    },
                    SheetColumn {
                        key: "category".into(),
                        label: "Catégorie (Bio/Magie/Deck)".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "effect".into(),
                        label: "Effet narratif & règles".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "cues_dispositions".to_string(),
                title: "Traits & Accroches Narratives (Cues)".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "kind".into(),
                        label: "Type (Trait / Accroche / Défaut)".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "text".into(),
                        label: "Réplique / Description".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "weapons_gear".to_string(),
                title: "Armes & Équipement".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Arme / Objet".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "damage".into(),
                        label: "Dégâts / Portée".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "notes".into(),
                        label: "Notes".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::List {
                id: "contacts".to_string(),
                title: "Contacts".to_string(),
                columns: vec![
                    SheetColumn {
                        key: "name".into(),
                        label: "Nom".into(),
                        kind: "text".into(),
                    },
                    SheetColumn {
                        key: "role".into(),
                        label: "Métier / Faction".into(),
                        kind: "text".into(),
                    },
                ],
            },
            SheetSection::Health {
                id: "health".to_string(),
                title: "Moniteurs Physique, Étourdissant & Armure".to_string(),
                wound_levels: vec![
                    SheetHealthLevel {
                        id: "armor".into(),
                        label: "Cases d'Armure cochées".into(),
                        penalty: 0,
                        boxes: 12,
                    },
                    SheetHealthLevel {
                        id: "physical".into(),
                        label: "Dégâts Physiques".into(),
                        penalty: -1,
                        boxes: 12,
                    },
                    SheetHealthLevel {
                        id: "stun".into(),
                        label: "Dégâts Étourdissants".into(),
                        penalty: -1,
                        boxes: 12,
                    },
                ],
                fatigue_levels: vec![
                    SheetHealthLevel {
                        id: "plot_0".into(),
                        label: "0 Point d'Anarchie".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "plot_1".into(),
                        label: "1 Point d'Anarchie".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "plot_2".into(),
                        label: "2 Points d'Anarchie".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                    SheetHealthLevel {
                        id: "plot_3".into(),
                        label: "3+ Points d'Anarchie".into(),
                        penalty: 0,
                        boxes: 1,
                    },
                ],
            },
        ],
    }
}

pub fn generic_schema() -> SheetSchema {
    SheetSchema {
        system_id: "generic".to_string(),
        display_name: "Fiche Générique".to_string(),
        sections: vec![
            SheetSection::Identity {
                id: "identity".to_string(),
                title: "Identité".to_string(),
                fields: vec![
                    SheetField {
                        key: "faction".into(),
                        label: "Faction / Allégeance".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                    SheetField {
                        key: "concept".into(),
                        label: "Concept".into(),
                        kind: "text".into(),
                        min: None,
                        max: None,
                    },
                ],
            },
            SheetSection::ScoreGrid {
                id: "characteristics".to_string(),
                title: "Attributs".to_string(),
                fields: vec![],
            },
        ],
    }
}

pub fn all_sheet_schemas() -> Vec<SheetSchema> {
    vec![
        ars_magica_5e_schema(),
        dnd_5e_2014_schema(),
        dnd_5e_2024_schema(),
        shadowrun_6e_schema(),
        shadowrun_anarchy_schema(),
        generic_schema(),
    ]
}

pub fn get_sheet_schema_by_id(id: &str) -> Option<SheetSchema> {
    all_sheet_schemas().into_iter().find(|s| s.system_id == id)
}

pub fn resolve_schema_for_theater(theater_id: &str, system_hint: &str) -> SheetSchema {
    let combined = format!("{} {}", theater_id, system_hint).to_lowercase();
    if combined.contains("ars") || combined.contains("magica") || combined.contains("hermes") {
        ars_magica_5e_schema()
    } else if combined.contains("anarchy") {
        shadowrun_anarchy_schema()
    } else if combined.contains("shadowrun") || combined.contains("sr6") {
        shadowrun_6e_schema()
    } else if combined.contains("2024") {
        dnd_5e_2024_schema()
    } else if combined.contains("dnd")
        || combined.contains("d&d")
        || combined.contains("strahd")
        || combined.contains("5e")
    {
        dnd_5e_2014_schema()
    } else {
        generic_schema()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ars_magica_5e_schema_has_canonical_sections() {
        let schema = ars_magica_5e_schema();
        assert_eq!(schema.system_id, "ars_magica_5e");

        let mut char_count = 0;
        let mut tech_count = 0;
        let mut form_count = 0;
        for sec in &schema.sections {
            if let SheetSection::ScoreGrid { id, fields, .. } = sec {
                match id.as_str() {
                    "characteristics" => char_count = fields.len(),
                    "techniques" => tech_count = fields.len(),
                    "forms" => form_count = fields.len(),
                    _ => {}
                }
            }
        }
        assert_eq!(char_count, 8);
        assert_eq!(tech_count, 5);
        assert_eq!(form_count, 10);
    }

    #[test]
    fn test_all_sheet_schemas_and_theater_resolution() {
        let catalog = all_sheet_schemas();
        assert_eq!(catalog.len(), 6);
        assert_eq!(
            resolve_schema_for_theater("ArsMagica.dramatis", "").system_id,
            "ars_magica_5e"
        );
        assert_eq!(
            resolve_schema_for_theater("Shadowrun6e.dramatis", "").system_id,
            "shadowrun_6e"
        );
        assert_eq!(
            resolve_schema_for_theater("ShadowrunAnarchy.dramatis", "").system_id,
            "shadowrun_anarchy"
        );
        assert_eq!(
            resolve_schema_for_theater("Strahd.dramatis", "").system_id,
            "dnd_5e_2014"
        );
        assert_eq!(
            resolve_schema_for_theater("Campaign.dramatis", "D&D 2024").system_id,
            "dnd_5e_2024"
        );
    }
}
