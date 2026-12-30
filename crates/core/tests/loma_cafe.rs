//! Core rules exercised on the Loma Café seed.

use std::collections::BTreeSet;

use inkrivet_core::{
    Document, EncodeError, Issue, IssueCode, MAX_DOCUMENT_BYTES, Manifest, ManifestError, Mode,
    PublicPage, Resolution, public_page, resolve, validate,
};
use serde_json::{Value, json};

const SEED: &str = include_str!("../../../contracts/fixtures/loma-cafe.document.json");
const MANIFEST: &str = include_str!("../../../contracts/blocks/loma-cafe.manifest.json");
const HERO: &str = "/pages/0/blocks/0";
const PRODUCTS: &str = "/pages/0/blocks/1";

fn seed() -> Value {
    serde_json::from_str(SEED).unwrap()
}

/// The seed with one value changed or added; `pointer` is a JSON Pointer.
fn seed_with(pointer: &str, value: Value) -> Value {
    let mut doc = seed();
    set(&mut doc, pointer, value);
    doc
}

fn set(doc: &mut Value, pointer: &str, value: Value) {
    let (parent, key) = pointer.rsplit_once('/').unwrap();
    match doc.pointer_mut(parent).unwrap() {
        Value::Object(map) => {
            map.insert(key.into(), value);
        }
        Value::Array(items) if key == "-" => items.push(value),
        Value::Array(items) => items[key.parse::<usize>().unwrap()] = value,
        other => panic!("{parent} is not a container: {other}"),
    }
}

fn check(doc: Value, mode: Mode<'_>) -> Vec<Issue> {
    let doc: Document = serde_json::from_value(doc).unwrap();
    validate(&doc, &Manifest::from_json(MANIFEST).unwrap(), mode)
}

fn draft(doc: Value) -> Vec<(IssueCode, String)> {
    summary(check(doc, Mode::Draft))
}

fn publish(doc: Value) -> Vec<(IssueCode, String)> {
    let ready_media = BTreeSet::from(["img_farm".to_owned()]);
    summary(check(
        doc,
        Mode::Publish {
            ready_media: &ready_media,
        },
    ))
}

fn summary(issues: Vec<Issue>) -> Vec<(IssueCode, String)> {
    issues.into_iter().map(|i| (i.code, i.field)).collect()
}

fn one(code: IssueCode, field: &str) -> Vec<(IssueCode, String)> {
    vec![(code, field.to_owned())]
}

fn page(id: &str, path: &str) -> Value {
    json!({
        "id": id, "path": path, "layout": "default",
        "seo": { "title": "Tastings", "description": "", "index": true },
        "blocks": []
    })
}

#[test]
fn seed_is_valid_and_round_trips() {
    assert_eq!(draft(seed()), []);
    assert_eq!(publish(seed()), []);
    let doc = Document::from_json(SEED).unwrap();
    assert_eq!(Document::from_json(&doc.to_json().unwrap()).unwrap(), doc);
}

#[test]
fn rejects_unknown_fields_in_the_structure() {
    for pointer in [
        "/extra",
        "/globals/extra",
        "/globals/navigation/0/extra",
        "/pages/0/extra",
        "/pages/0/seo/extra",
        "/pages/0/blocks/0/extra",
    ] {
        let doc = seed_with(pointer, json!(1));
        assert!(
            serde_json::from_value::<Document>(doc).is_err(),
            "{pointer}"
        );
    }
}

#[test]
fn rejects_unknown_fields_and_blocks_from_the_manifest_even_in_draft() {
    let doc = seed_with(&format!("{HERO}/props/color"), json!("red"));
    assert_eq!(draft(doc), one(IssueCode::UnknownField, "color"));

    let doc = seed_with(&format!("{PRODUCTS}/props/items/0/sku"), json!("A1"));
    assert_eq!(draft(doc), one(IssueCode::UnknownField, "items.0.sku"));

    let doc = seed_with(&format!("{HERO}/type"), json!("video"));
    assert_eq!(draft(doc), one(IssueCode::UnknownBlock, "type"));

    let doc = seed_with(&format!("{HERO}/version"), json!(2));
    assert_eq!(draft(doc), one(IssueCode::UnknownBlock, "type"));
}

#[test]
fn rejects_duplicate_ids_even_in_draft() {
    let doc = seed_with("/pages/-", page("pg_home", "/tastings"));
    assert_eq!(draft(doc), one(IssueCode::DuplicateId, "id"));

    let doc = seed_with(&format!("{PRODUCTS}/id"), json!("blk_intro"));
    assert_eq!(draft(doc), one(IssueCode::DuplicateId, "id"));

    // The same block on another page counts too.
    let mut other = page("pg_tastings", "/tastings");
    other["blocks"] = json!([seed().pointer(PRODUCTS).unwrap()]);
    let doc = seed_with("/pages/-", other);
    assert_eq!(draft(doc), one(IssueCode::DuplicateId, "id"));
}

#[test]
fn rejects_malformed_links_even_in_draft() {
    let href = format!("{HERO}/props/ctaHref");
    for bad in [
        "javascript:alert(1)",
        "https://a b",
        "//example.com",
        "coffees",
        "#",
        "#Coffees",
        "/tastings/",
        "/tastings#schedule",
    ] {
        assert_eq!(
            draft(seed_with(&href, json!(bad))),
            one(IssueCode::InvalidLink, "ctaHref"),
            "{bad}"
        );
    }
}

#[test]
fn broken_links_only_block_publishing() {
    let href = format!("{HERO}/props/ctaHref");
    for broken in ["#schedule", "/tastings"] {
        let doc = seed_with(&href, json!(broken));
        assert_eq!(draft(doc.clone()), []);
        assert_eq!(publish(doc), one(IssueCode::BrokenLink, "ctaHref"));
    }

    let mut doc = seed_with(&href, json!("/tastings"));
    set(&mut doc, "/pages/-", page("pg_tastings", "/tastings"));
    assert_eq!(publish(doc), []);

    // An anchor in a hidden block does not exist in the HTML.
    let doc = seed_with(&format!("{PRODUCTS}/visible"), json!(false));
    assert_eq!(publish(doc), one(IssueCode::BrokenLink, "ctaHref"));
}

#[test]
fn links_inside_a_text_also_have_to_lead_somewhere() {
    let title = |links: [&str; 2]| {
        let runs = links.map(|link| json!({"text": "x", "link": link}));
        seed_with(&format!("{HERO}/props/title"), json!({"runs": runs}))
    };
    assert_eq!(publish(title(["#coffees", "https://example.com"])), []);
    let broken = title(["/tastings", "#schedule"]);
    assert_eq!(draft(broken.clone()), []);
    // Once per text, however many there are.
    assert_eq!(publish(broken), one(IssueCode::BrokenLink, "title"));
    assert_eq!(
        draft(title(["#coffees", "javascript:alert(1)"])),
        one(IssueCode::InvalidLink, "title")
    );
}

#[test]
fn anchors_are_unique_per_page() {
    let mut copy = seed().pointer(PRODUCTS).unwrap().clone();
    copy["id"] = json!("blk_menu2");
    let doc = seed_with("/pages/0/blocks/-", copy);
    assert_eq!(draft(doc.clone()), []);
    assert_eq!(publish(doc), one(IssueCode::DuplicateAnchor, "anchor"));
}

#[test]
fn incomplete_content_only_blocks_publishing() {
    let title = format!("{HERO}/props/title");
    for empty in ["", "   ", "\u{feff}"] {
        let doc = seed_with(&title, json!(empty));
        assert_eq!(draft(doc.clone()), []);
        assert_eq!(publish(doc), one(IssueCode::Required, "title"));
    }

    let mut doc = seed();
    let props = doc.pointer_mut(&format!("{HERO}/props")).unwrap();
    props.as_object_mut().unwrap().remove("ctaLabel");
    assert_eq!(draft(doc.clone()), []);
    assert_eq!(publish(doc), one(IssueCode::Required, "ctaLabel"));

    let doc = seed_with(&format!("{PRODUCTS}/props/items"), json!([]));
    assert_eq!(draft(doc.clone()), []);
    assert_eq!(publish(doc), one(IssueCode::Required, "items"));

    // `eyebrow` is optional: it may be empty, or missing if the site added it later.
    let mut doc = seed();
    let props = doc.pointer_mut(&format!("{HERO}/props")).unwrap();
    props.as_object_mut().unwrap().remove("eyebrow");
    assert_eq!(publish(doc), []);
    assert_eq!(
        publish(seed_with(&format!("{HERO}/props/eyebrow"), json!(""))),
        []
    );
}

#[test]
fn text_length_counts_trimmed_characters() {
    let title = format!("{HERO}/props/title");
    let fits = format!("  {}  ", "🦊".repeat(100));
    assert_eq!(draft(seed_with(&title, json!(fits))), []);
    let long = "🦊".repeat(100) + "a";
    assert_eq!(
        draft(seed_with(&title, json!(long))),
        one(IssueCode::TooLong, "title")
    );
}

#[test]
fn rejects_values_outside_the_rule() {
    let price = format!("{PRODUCTS}/props/items/0/priceMinor");
    for (value, code) in [
        (json!(-1), IssueCode::OutOfRange),
        (json!(195.5), IssueCode::InvalidType),
        (json!("19500"), IssueCode::InvalidType),
        (json!(null), IssueCode::InvalidType),
    ] {
        assert_eq!(
            draft(seed_with(&price, value)),
            one(code, "items.0.priceMinor")
        );
    }
    let doc = seed_with(&format!("{HERO}/props/align"), json!("right"));
    assert_eq!(draft(doc), one(IssueCode::InvalidOption, "align"));

    let doc = seed_with(&format!("{PRODUCTS}/props/items/0"), json!("Altura"));
    assert_eq!(draft(doc), one(IssueCode::InvalidType, "items.0"));

    let product = seed()
        .pointer(&format!("{PRODUCTS}/props/items/0"))
        .unwrap()
        .clone();
    let doc = seed_with(&format!("{PRODUCTS}/props/items"), json!(vec![product; 51]));
    assert_eq!(draft(doc), one(IssueCode::TooManyItems, "items"));
}

#[test]
fn media_must_be_ready_to_publish() {
    let image = format!("{HERO}/props/imageId");
    let doc = seed_with(&image, json!("img_other"));
    assert_eq!(draft(doc.clone()), []);
    assert_eq!(publish(doc), one(IssueCode::MissingMedia, "imageId"));
    let doc = seed_with(&image, json!("../secret"));
    assert_eq!(draft(doc), one(IssueCode::InvalidId, "imageId"));
}

#[test]
fn theme_and_layout_must_be_installed() {
    let doc = seed_with("/theme", json!("other"));
    assert_eq!(draft(doc), one(IssueCode::InvalidOption, "theme"));
    let doc = seed_with("/pages/0/layout", json!("campaign"));
    assert_eq!(draft(doc), one(IssueCode::InvalidOption, "layout"));
}

#[test]
fn the_site_only_looks_as_its_options_allow() {
    // What was not chosen is missing, as in the documents from before.
    assert_eq!(publish(seed_with("/style", json!({}))), []);
    let some = json!({ "palette": "cocoa", "buttons": "pill" });
    assert_eq!(publish(seed_with("/style", some)), []);

    let other = seed_with("/style", json!({ "palette": "neon" }));
    assert_eq!(draft(other), one(IssueCode::InvalidOption, "style.palette"));
    let number = seed_with("/style", json!({ "palette": 3 }));
    assert_eq!(draft(number), one(IssueCode::InvalidType, "style.palette"));
    let unknown = seed_with("/style", json!({ "css": "body{}" }));
    assert_eq!(draft(unknown), one(IssueCode::UnknownField, "style.css"));
}

#[test]
fn page_paths() {
    let doc = seed_with("/pages/-", page("pg_x", "/admin/x"));
    assert_eq!(draft(doc), one(IssueCode::ReservedPath, "path"));
    let doc = seed_with("/pages/-", page("pg_x", "/../x"));
    assert_eq!(draft(doc), one(IssueCode::InvalidPath, "path"));
    let doc = seed_with("/pages/-", page("pg_x", "/"));
    assert_eq!(draft(doc.clone()), []);
    assert_eq!(publish(doc), one(IssueCode::DuplicatePath, "path"));
}

#[test]
fn the_menu_can_lead_outside_the_site() {
    let link = |href: &str| json!({ "id": "lnk_a", "label": "Shop", "href": href });
    let add = |link: Value| seed_with("/globals/navigation/-", link);
    let doc = add(link("https://shop.example/"));
    assert_eq!(publish(doc.clone()), []);
    let doc: Document = serde_json::from_value(doc).unwrap();
    let Resolution::Page(page) = resolve(&doc, "/", &Manifest::from_json(MANIFEST).unwrap()) else {
        panic!("the home page exists");
    };
    assert_eq!(
        page.navigation.last().unwrap().href,
        "https://shop.example/"
    );

    // Never something the browser would run.
    let wrong = |link: Value, code, field: &str| {
        let at = seed()["globals"]["navigation"].as_array().unwrap().len();
        let field = format!("globals.navigation.{at}{field}");
        assert_eq!(draft(add(link)), one(code, &field));
    };
    wrong(link("javascript:alert(1)"), IssueCode::InvalidLink, ".href");
    wrong(json!({ "label": "Nowhere" }), IssueCode::InvalidType, "");
    let both = json!({ "id": "lnk_a", "pageId": "pg_home", "label": "x" });
    wrong(both, IssueCode::InvalidType, "");
}

#[test]
fn a_page_can_wait_as_a_draft_but_not_the_home_page() {
    let mut half = page("pg_x", "/x");
    half["hidden"] = json!(true);
    half["seo"]["title"] = json!("");
    let doc = seed_with("/pages/-", half);
    assert_eq!(publish(doc.clone()), []);
    let doc: Document = serde_json::from_value(doc).unwrap();
    let manifest = Manifest::from_json(MANIFEST).unwrap();
    assert_eq!(resolve(&doc, "/x", &manifest), Resolution::NotFound);
    let doc = seed_with("/pages/0/hidden", json!(true));
    assert_eq!(draft(doc), one(IssueCode::InvalidOption, "hidden"));
}

#[test]
fn navigation_and_redirects_point_to_existing_pages() {
    let doc = seed_with("/globals/navigation/0/pageId", json!("pg_tastings"));
    assert_eq!(draft(doc.clone()), []);
    assert_eq!(
        publish(doc),
        one(IssueCode::MissingPage, "globals.navigation.0.pageId")
    );

    let ok = json!({ "from": "/start", "pageId": "pg_home" });
    assert_eq!(publish(seed_with("/redirects/-", ok)), []);
    let missing = json!({ "from": "/start", "pageId": "pg_tastings" });
    assert_eq!(
        publish(seed_with("/redirects/-", missing)),
        one(IssueCode::MissingPage, "redirects.0.pageId")
    );
    let shadows_page = json!({ "from": "/", "pageId": "pg_home" });
    assert_eq!(
        publish(seed_with("/redirects/-", shadows_page)),
        one(IssueCode::DuplicatePath, "redirects.0.from")
    );
}

#[test]
fn issues_locate_page_and_block() {
    let issues = check(
        seed_with(&format!("{HERO}/props/align"), json!("right")),
        Mode::Draft,
    );
    assert_eq!(issues[0].page_id.as_deref(), Some("pg_home"));
    assert_eq!(issues[0].block_id.as_deref(), Some("blk_intro"));
}

#[test]
fn unsupported_schema_stops_validation() {
    let doc = seed_with("/schemaVersion", json!(2));
    assert_eq!(
        draft(doc),
        one(IssueCode::UnsupportedSchema, "schemaVersion")
    );
}

#[test]
fn size_limit_applies_to_the_serialized_document() {
    let mut doc = Document::from_json(SEED).unwrap();
    doc.globals.footer.clear();
    let base = doc.to_json().unwrap().len();
    doc.globals.footer = "a".repeat(MAX_DOCUMENT_BYTES - base);
    assert_eq!(doc.to_json().unwrap().len(), MAX_DOCUMENT_BYTES);
    doc.globals.footer.push('a');
    assert!(matches!(doc.to_json(), Err(EncodeError::TooLarge { .. })));
}

#[test]
fn manifest_rejects_duplicates_and_other_schemas() {
    let mut manifest: Value = serde_json::from_str(MANIFEST).unwrap();
    let hero = manifest["blocks"][0].clone();
    manifest["blocks"].as_array_mut().unwrap().push(hero);
    assert!(matches!(
        Manifest::from_json(&manifest.to_string()),
        Err(ManifestError::DuplicateBlock { .. })
    ));
    manifest["schemaVersion"] = json!(2);
    assert!(matches!(
        Manifest::from_json(&manifest.to_string()),
        Err(ManifestError::UnsupportedSchema(2))
    ));
    // A typo in a rule must not go unnoticed.
    let typo = MANIFEST.replacen("\"trim\"", "\"trimm\"", 1);
    assert!(matches!(
        Manifest::from_json(&typo),
        Err(ManifestError::Json(_))
    ));
}

/// The SDK checks these same cases with its schema.
#[test]
fn agrees_with_the_sdk() {
    let cases = include_str!("../../../contracts/fixtures/block-cases.json");
    let cases: Value = serde_json::from_str(cases).unwrap();
    for case in cases["cases"].as_array().unwrap() {
        let mut doc = seed();
        let kind = case["block"].as_str().unwrap();
        let block = match kind {
            "hero" => HERO,
            "products" => PRODUCTS,
            // Not in the seed.
            _ => {
                let blocks = doc.pointer_mut("/pages/0/blocks").unwrap();
                blocks.as_array_mut().unwrap().push(json!({
                    "id": "blk_case", "type": kind, "version": 1, "visible": true,
                    "props": cases["blocks"][kind],
                }));
                "/pages/0/blocks/2"
            }
        };
        let props = doc.pointer_mut(&format!("{block}/props")).unwrap();
        let props = props.as_object_mut().unwrap();
        let field = case["field"].as_str().unwrap();
        if case["remove"] == true {
            props.remove(field);
        } else if let Some(repeat) = case["repeat"].as_array() {
            let times = repeat[1].as_u64().unwrap() as usize;
            props.insert(
                field.into(),
                json!(repeat[0].as_str().unwrap().repeat(times)),
            );
        } else {
            props.insert(field.into(), case["value"].clone());
        }
        // Removing the anchor breaks the hero link: that is another rule.
        let mut issues = publish(doc);
        issues.retain(|(code, _)| *code != IssueCode::BrokenLink);
        assert_eq!(
            issues.is_empty(),
            case["valid"] == true,
            "{case}: {issues:?}"
        );
    }
}

fn piece(id: &str, props: Value) -> Value {
    json!({ "id": id, "type": "button", "visible": true, "props": props })
}

/// The seed with a section of columns that takes the place of the products.
fn seed_with_columns(columns: Value) -> Value {
    let block = json!({
        "id": "blk_columns", "type": "columns", "version": 1, "visible": true,
        "props": { "columns": columns }
    });
    let mut doc = seed_with(PRODUCTS, block);
    set(&mut doc, &format!("{HERO}/props/ctaHref"), json!("/"));
    doc
}

#[test]
fn problems_inside_a_column_say_where_they_are() {
    let broken = json!([
        { "id": "col_a", "span": 7, "pieces": [] },
        { "id": "col_b", "span": 5, "pieces": [
            piece("pc_a", json!({ "label": "", "href": "/tastings" })),
            piece("pc_a", json!({ "label": "Go", "href": "tastings" })),
        ]},
    ]);
    let props = |piece: u8, field: &str| format!("columns.1.pieces.{piece}.props.{field}");
    let draft_issues = vec![
        (IssueCode::DuplicateId, "columns.1.pieces.1.id".into()),
        (IssueCode::InvalidLink, props(1, "href")),
    ];
    assert_eq!(draft(seed_with_columns(broken.clone())), draft_issues);
    let mut all = vec![(IssueCode::Required, props(0, "label"))];
    all.extend(draft_issues);
    all.push((IssueCode::BrokenLink, props(0, "href")));
    assert_eq!(publish(seed_with_columns(broken)), all);
}

#[test]
fn what_is_hidden_inside_a_column_does_not_reach_the_site() {
    let image = |id: &str, visible: bool| {
        json!({
            "id": id, "type": "image", "visible": visible,
            "props": { "imageId": format!("img_{id}"), "alt": "x" }
        })
    };
    let doc = seed_with_columns(json!([
        { "id": "col_a", "span": 12, "pieces": [image("pc_seen", true), image("pc_hidden", false)] },
    ]));
    let doc: Document = serde_json::from_value(doc).unwrap();
    let manifest = Manifest::from_json(MANIFEST).unwrap();
    let page = public_page(&doc, &doc.pages[0], &manifest, None);
    assert!(!serde_json::to_string(&page).unwrap().contains("hidden"));
    let ids = page.media_ids(&manifest);
    assert!(ids.contains("img_pc_seen") && !ids.contains("img_pc_hidden"));
}

/// What a visitor gets at that address.
fn visit(doc: &Value, path: &str) -> Resolution {
    let doc: Document = serde_json::from_value(doc.clone()).unwrap();
    resolve(&doc, path, &Manifest::from_json(MANIFEST).unwrap())
}

fn visit_page(doc: &Value, path: &str) -> PublicPage {
    match visit(doc, path) {
        Resolution::Page(page) => *page,
        other => panic!("{path}: {other:?}"),
    }
}

/// The seed with a second page, that visitors can read in Spanish.
fn seed_in_spanish() -> Value {
    let mut doc = seed();
    set(&mut doc, "/languages/1/visible", json!(true));
    set(&mut doc, "/pages/-", page("pg_tastings", "/tastings"));
    set(
        &mut doc,
        "/redirects",
        json!([{ "from": "/old", "pageId": "pg_tastings" }]),
    );
    doc
}

#[test]
fn each_language_has_its_addresses() {
    let mut doc = seed_in_spanish();
    let home = visit_page(&doc, "/es");
    assert_eq!(
        (&*home.language, &*home.path, &*home.home),
        ("es", "/es", "/es")
    );
    assert_eq!(home.navigation[0].href, "/es");
    let page = visit_page(&doc, "/es/tastings");
    let known: Vec<_> = page
        .languages
        .iter()
        .map(|l| (&*l.code, &*l.path))
        .collect();
    assert_eq!(known, [("en", "/tastings"), ("es", "/es/tastings")]);
    assert_eq!(
        visit(&doc, "/es/old"),
        Resolution::Redirect("/es/tastings".into())
    );
    for unknown in ["/es/nothing", "/esp", "/fr", "/en"] {
        assert_eq!(visit(&doc, unknown), Resolution::NotFound, "{unknown}");
    }
    // Until it is chosen, nobody sees it.
    set(&mut doc, "/languages/1/visible", json!(false));
    assert_eq!(visit(&doc, "/es"), Resolution::NotFound);
    let home = visit_page(&doc, "/");
    assert_eq!((&*home.language, home.languages.len()), ("en", 0));
    assert_eq!(publish(doc), []);
}

#[test]
fn each_site_chooses_its_languages() {
    let main = |languages: Value| {
        let doc = seed_with("/languages", languages);
        assert_eq!(publish(doc.clone()), []);
        visit_page(&doc, "/").language
    };
    assert_eq!(main(json!([])), "en");
    let (spanish, brazilian) = (
        json!({ "code": "es", "label": "Español" }),
        json!({ "code": "pt-br", "label": "Português", "visible": true }),
    );
    assert_eq!(main(json!([spanish, brazilian])), "es");

    // Two that are the same, one that is not a language and one that is an address of the system.
    let same = |code: &str| json!({ "code": code, "label": "X" });
    let doc = seed_with(
        "/languages",
        json!([spanish, same("es"), same("E"), same("api")]),
    );
    let wrong = [1, 2, 3].map(|i| (IssueCode::InvalidOption, format!("languages.{i}.code")));
    assert_eq!(draft(doc), wrong);
    let nameless = json!([{ "code": "es", "label": " " }]);
    assert_eq!(
        draft(seed_with("/languages", nameless)),
        one(IssueCode::Required, "languages.0.label")
    );
    let many: Vec<_> = (b'a'..=b'u')
        .map(|c| same(&format!("x{}", c as char)))
        .collect();
    assert_eq!(
        draft(seed_with("/languages", json!(many))),
        one(IssueCode::TooManyItems, "languages")
    );
}

#[test]
fn what_has_no_translation_shows_in_the_main_language() {
    let mut doc = seed_in_spanish();
    let hero = format!("{HERO}/props");
    set(&mut doc, &format!("{hero}/eyebrow"), json!("Coffee"));
    set(&mut doc, &format!("{hero}/ctaHref"), json!("/tastings"));
    let words = json!({ "title": "Del monte a tu taza", "eyebrow": "  ", "imageId": "img_other" });
    set(&mut doc, &format!("{hero}/@es"), words);
    set(
        &mut doc,
        "/globals/translations",
        json!({ "es": { "footer": "Pie" } }),
    );
    set(
        &mut doc,
        "/globals/navigation/0/translations",
        json!({ "es": "Inicio" }),
    );
    set(
        &mut doc,
        "/pages/0/translations",
        json!({ "es": { "description": "Café" } }),
    );

    let page = visit_page(&doc, "/es");
    let props = &page.blocks[0].props;
    assert_eq!(props["title"], "Del monte a tu taza");
    assert_eq!(props["eyebrow"], "Coffee");
    assert_eq!(props["ctaHref"], "/es/tastings");
    assert_eq!(
        (&*page.footer, &*page.navigation[0].label),
        ("Pie", "Inicio")
    );
    assert_eq!(
        (&*page.seo.title, &*page.seo.description),
        ("Loma Café | Specialty coffee from Chiapas", "Café")
    );
    let manifest = Manifest::from_json(MANIFEST).unwrap();
    assert!(page.media_ids(&manifest).contains("img_other"));

    let page = visit_page(&doc, "/");
    assert_eq!(page.blocks[0].props["ctaHref"], "/tastings");
    assert!(!serde_json::to_string(&page.blocks).unwrap().contains("@es"));
    assert!(!page.media_ids(&manifest).contains("img_other"));
}

#[test]
fn translations_reach_what_is_inside_a_section() {
    let text = json!({
        "id": "pc_a", "type": "text", "visible": true,
        "props": {
            "text": { "level": 2, "runs": [{ "text": "Go", "link": "/tastings" }] },
            "@es": { "text": { "level": 4, "runs": [{ "text": "Ir", "link": "/tastings" }] } }
        }
    });
    let mut doc = seed_in_spanish();
    let block = json!({
        "id": "blk_columns", "type": "columns", "version": 1, "visible": true,
        "props": { "columns": [{ "id": "col_a", "span": 12, "pieces": [text] }] }
    });
    let form = json!({
        "id": "blk_form", "type": "contact", "version": 1, "visible": true,
        "props": { "questions": [{
            "id": "q_day", "kind": "choice", "label": "Day", "required": true,
            "options": ["Monday", "Friday"],
            "@es": { "label": "Día", "options": { "Friday": "Viernes", "Gone": "x" } }
        }] }
    });
    set(&mut doc, "/pages/1/blocks", json!([block, form]));
    set(
        &mut doc,
        &format!("{PRODUCTS}/props/items/0/@es"),
        json!({ "name": "Altura" }),
    );

    let page = visit_page(&doc, "/es/tastings");
    // The level of a heading is part of the design.
    assert_eq!(
        page.blocks[0].props["columns"][0]["pieces"][0]["props"],
        json!({ "text": { "level": 2, "runs": [{ "text": "Ir", "link": "/es/tastings" }] } })
    );
    let question = &page.blocks[1].props["questions"][0];
    assert_eq!(question["label"], "Día");
    assert_eq!(question["options"], json!(["Monday", "Friday"]));
    assert_eq!(question["names"], json!(["Monday", "Viernes"]));
    let home = visit_page(&doc, "/es");
    assert_eq!(home.blocks[1].props["items"][0]["name"], "Altura");
}

#[test]
fn problems_in_a_translation_say_where_they_are() {
    let mut doc = seed();
    let words = json!({ "title": "a".repeat(101), "ctaHref": "/nowhere" });
    set(&mut doc, &format!("{HERO}/props/@es"), words);
    set(
        &mut doc,
        &format!("{PRODUCTS}/props/items/0/@es"),
        json!({ "currency": "MXN" }),
    );
    let draft_issues = [
        (IssueCode::TooLong, "@es.title".to_owned()),
        (IssueCode::UnknownField, "items.0.@es.currency".to_owned()),
    ];
    assert_eq!(draft(doc.clone()), draft_issues);
    let mut all = draft_issues.to_vec();
    all.push((IssueCode::BrokenLink, "@es.ctaHref".into()));
    assert_eq!(publish(doc), all);
}

#[test]
fn a_page_cannot_take_the_address_of_a_language() {
    for path in ["/es", "/es/tastings"] {
        let doc = seed_with("/pages/-", page("pg_tastings", path));
        // It could have been there before the language was added.
        assert_eq!(draft(doc.clone()), []);
        assert_eq!(publish(doc), one(IssueCode::ReservedPath, "path"));
    }
    assert_eq!(
        publish(seed_with("/pages/-", page("pg_tastings", "/espresso"))),
        []
    );
}
