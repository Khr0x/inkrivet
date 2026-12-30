//! Entries of a collection: which ones visitors see, and what publishing asks of them.

use std::collections::BTreeSet;

use inkrivet_core::{
    Block, Document, IssueCode, Manifest, Mode, PublicPage, Resolution, changed_paths, resolve,
    validate, validate_block,
};
use serde_json::{Value, json};

const SEED: &str = include_str!("../../../contracts/fixtures/loma-cafe.document.json");
const MANIFEST: &str = include_str!("../../../contracts/blocks/loma-cafe.manifest.json");
const CASES: &str = include_str!("../../../contracts/fixtures/block-cases.json");

/// Loma Café with a blog.
fn manifest() -> Manifest {
    let mut manifest: Value = serde_json::from_str(MANIFEST).unwrap();
    let text = |max: u32| json!({ "kind": "text", "maxLength": max, "trim": true });
    let field = |label: &str, required: bool, rule: Value| json!({ "label": label, "required": required, "rule": rule });
    let blocks = manifest["blocks"].as_array_mut().unwrap();
    blocks.push(json!({ "type": "post", "version": 1, "label": "Post", "fields": {
        "title": field("Title", true, json!({ "kind": "text", "maxLength": 100, "trim": true, "format": { "levels": [1] } })),
        "summary": field("Summary", false, text(200)),
        "date": field("Date", false, json!({ "kind": "date" })),
        "cover": field("Cover", false, json!({ "kind": "media" })),
        "source": field("Source", false, json!({ "kind": "link" })),
    } }));
    blocks.push(
        json!({ "type": "posts", "version": 1, "label": "Posts", "fields": {
        "posts": field("How many", false, json!({ "kind": "entries", "collection": "blog" })),
    } }),
    );
    manifest["collections"] = json!([{
        "name": "blog", "label": "Blog", "item": "Post", "path": "/blog", "block": "post",
        "title": "title", "description": "summary", "date": "date",
    }]);
    Manifest::from_json(&manifest.to_string()).unwrap()
}

fn post(id: &str, date: &str) -> Value {
    json!({
        "id": format!("pg_{id}"), "path": format!("/blog/{id}"), "layout": "default", "collection": "blog",
        "seo": { "title": "", "description": "", "index": true },
        "blocks": [{ "id": format!("blk_{id}"), "type": "post", "version": 1, "visible": true, "props": {
            "title": format!("About {id}"), "summary": "", "date": date, "cover": "", "source": "",
        } }],
    })
}

/// A listing on the home page, and three posts. The last one is hidden and half done.
fn blog() -> Value {
    let mut doc: Value = serde_json::from_str(SEED).unwrap();
    let list =
        json!({ "id": "blk_list", "type": "posts", "version": 1, "visible": true, "props": {} });
    doc["pages"][0]["blocks"].as_array_mut().unwrap().push(list);
    let mut draft = post("draft", "2026-05-01");
    draft["hidden"] = json!(true);
    draft["blocks"][0]["props"]["title"] = json!("");
    let pages = doc["pages"].as_array_mut().unwrap();
    pages.extend([
        post("beans", "2026-01-10"),
        post("roast", "2026-03-31"),
        draft,
    ]);
    doc
}

fn read(doc: &Value) -> Document {
    serde_json::from_value(doc.clone()).unwrap()
}

fn publish(doc: &Value) -> Vec<(IssueCode, String)> {
    let ready_media = BTreeSet::from(["img_farm".to_owned()]);
    let mode = Mode::Publish {
        ready_media: &ready_media,
    };
    let issues = validate(&read(doc), &manifest(), mode);
    issues
        .into_iter()
        .map(|issue| (issue.code, issue.field))
        .collect()
}

fn draft(doc: &Value) -> Vec<(IssueCode, String)> {
    let issues = validate(&read(doc), &manifest(), Mode::Draft);
    issues
        .into_iter()
        .map(|issue| (issue.code, issue.field))
        .collect()
}

fn visit(doc: &Value, path: &str) -> PublicPage {
    match resolve(&read(doc), path, &manifest()) {
        Resolution::Page(page) => *page,
        other => panic!("{path}: {other:?}"),
    }
}

fn listed(doc: &Value, path: &str) -> Vec<String> {
    let page = visit(doc, path);
    let list = page
        .blocks
        .iter()
        .find(|block| block.kind == "posts")
        .unwrap();
    let entries = list.props["posts"].as_array().unwrap().iter();
    entries
        .map(|entry| entry["href"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn lists_what_visitors_can_see_with_the_newest_first() {
    let mut doc = blog();
    assert_eq!(draft(&doc), []);
    assert_eq!(publish(&doc), []);
    assert_eq!(listed(&doc, "/"), ["/blog/roast", "/blog/beans"]);

    doc["pages"][3]["hidden"] = json!(false);
    assert_eq!(
        listed(&doc, "/"),
        ["/blog/draft", "/blog/roast", "/blog/beans"]
    );
    doc["pages"][0]["blocks"][2]["props"]["posts"] = json!(1);
    assert_eq!(listed(&doc, "/"), ["/blog/draft"]);

    // Of the same day, the last one added goes first; without a day, at the end.
    doc["pages"][0]["blocks"][2]["props"] = json!({});
    doc["pages"][1]["blocks"][0]["props"]["date"] = json!("");
    doc["pages"][3]["blocks"][0]["props"]["date"] = json!("2026-03-31");
    assert_eq!(
        listed(&doc, "/"),
        ["/blog/draft", "/blog/roast", "/blog/beans"]
    );
}

#[test]
fn without_a_date_they_are_in_the_order_of_the_document() {
    let mut manifest = manifest();
    manifest.collections[0].date = None;
    let Resolution::Page(page) = resolve(&read(&blog()), "/", &manifest) else {
        panic!("no page");
    };
    let entries = &page.blocks[2].props["posts"];
    assert_eq!(entries[0]["href"], "/blog/beans");
    assert_eq!(entries[1]["href"], "/blog/roast");
}

#[test]
fn an_entry_does_not_list_itself() {
    let mut doc = blog();
    let list =
        json!({ "id": "blk_more", "type": "posts", "version": 1, "visible": true, "props": {} });
    doc["pages"][1]["blocks"].as_array_mut().unwrap().push(list);
    assert_eq!(listed(&doc, "/blog/beans"), ["/blog/roast"]);
}

#[test]
fn entries_come_in_the_language_of_the_page_with_their_images() {
    let mut doc = blog();
    doc["languages"] = json!([
        { "code": "en", "label": "English" }, { "code": "es", "label": "Español", "visible": true }
    ]);
    let props = &mut doc["pages"][2]["blocks"][0]["props"];
    props["@es"] = json!({ "title": "Sobre el tueste" });
    props["cover"] = json!("img_farm");
    props["source"] = json!("/blog/beans");
    let page = visit(&doc, "/es");
    assert_eq!(
        page.blocks[2].props["posts"][0],
        json!({
            "href": "/es/blog/roast",
            "props": {
                "title": "Sobre el tueste", "summary": "", "date": "2026-03-31", "cover": "img_farm",
                "source": "/es/blog/beans",
            },
        })
    );
    doc["pages"][0]["blocks"][0]["props"]["imageId"] = json!("");
    assert!(
        visit(&doc, "/es")
            .media_ids(&manifest())
            .contains("img_farm")
    );
    assert_eq!(visit(&doc, "/es/blog/roast").seo.title, "Sobre el tueste");
}

#[test]
fn search_engines_read_its_fields_unless_they_have_their_own() {
    let mut doc = blog();
    let props = &mut doc["pages"][1]["blocks"][0]["props"];
    props["title"] = json!({ "level": 1, "runs": [{ "text": "All about\n" }, { "text": "beans", "bold": true }] });
    props["summary"] = json!("Where they come from.");
    let seo = visit(&doc, "/blog/beans").seo;
    assert_eq!(
        (seo.title.as_str(), seo.description.as_str()),
        ("All about beans", "Where they come from.")
    );
    doc["pages"][1]["seo"]["title"] = json!("Beans | Loma");
    assert_eq!(visit(&doc, "/blog/beans").seo.title, "Beans | Loma");
}

#[test]
fn a_hidden_entry_does_not_exist_for_visitors() {
    let mut doc = blog();
    let missing =
        |doc: &Value, path: &str| resolve(&read(doc), path, &manifest()) == Resolution::NotFound;
    assert!(missing(&doc, "/blog/draft"));

    // What led to it neither shows nor prevents publishing.
    doc["redirects"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "from": "/old", "pageId": "pg_draft" }));
    let menu = doc["globals"]["navigation"].as_array_mut().unwrap();
    menu.push(json!({ "pageId": "pg_draft", "label": "Draft" }));
    assert_eq!(publish(&doc), []);
    assert!(missing(&doc, "/old"));
    assert!(
        visit(&doc, "/")
            .navigation
            .iter()
            .all(|link| link.label != "Draft")
    );

    // A link inside a text would lead nowhere.
    doc["pages"][1]["blocks"][0]["props"]["source"] = json!("/blog/draft");
    assert_eq!(publish(&doc), [(IssueCode::BrokenLink, "source".into())]);
}

#[test]
fn shown_it_has_to_be_complete() {
    let mut doc = blog();
    doc["pages"][3]["hidden"] = json!(false);
    assert_eq!(publish(&doc), [(IssueCode::Required, "title".into())]);
    // What cannot even be saved is still wrong while hidden.
    doc["pages"][3]["hidden"] = json!(true);
    doc["pages"][3]["blocks"][0]["props"]["date"] = json!("soon");
    assert_eq!(publish(&doc), [(IssueCode::InvalidType, "date".into())]);
    // And what comes after it is checked again.
    let mut doc = blog();
    let mut last = post("last", "");
    last["blocks"][0]["props"]["title"] = json!("");
    doc["pages"].as_array_mut().unwrap().push(last);
    assert_eq!(publish(&doc), [(IssueCode::Required, "title".into())]);
}

#[test]
fn its_first_section_is_the_one_of_the_collection() {
    let wrong = |change: &dyn Fn(&mut Value)| {
        let mut doc = blog();
        change(&mut doc);
        draft(&doc)
    };
    let entry = vec![(IssueCode::InvalidOption, "collection".to_owned())];
    assert_eq!(wrong(&|doc| doc["pages"][1]["blocks"] = json!([])), entry);
    assert_eq!(
        wrong(&|doc| doc["pages"][1]["blocks"][0]["visible"] = json!(false)),
        entry
    );
    let unknown = wrong(&|doc| doc["pages"][1]["collection"] = json!("news"));
    assert_eq!(unknown, entry);

    let elsewhere = vec![(IssueCode::UnknownBlock, "type".to_owned())];
    let second = wrong(&|doc| {
        let mut copy = doc["pages"][1]["blocks"][0].clone();
        copy["id"] = json!("blk_copy");
        doc["pages"][1]["blocks"].as_array_mut().unwrap().push(copy);
    });
    assert_eq!(second, elsewhere);
    let plain = wrong(&|doc| {
        drop(
            doc["pages"][1]
                .as_object_mut()
                .unwrap()
                .remove("collection"),
        )
    });
    assert_eq!(plain, elsewhere);
    let hidden = wrong(&|doc| doc["pages"][0]["hidden"] = json!(true));
    assert_eq!(hidden, [(IssueCode::InvalidOption, "hidden".into())]);

    let block: Block = serde_json::from_value(blog()["pages"][1]["blocks"][0].clone()).unwrap();
    assert_eq!(
        validate_block(&block, &manifest())[0].code,
        IssueCode::UnknownBlock
    );
}

#[test]
fn an_entry_also_changes_the_pages_that_list_it() {
    let before = blog();
    let diff = |change: &dyn Fn(&mut Value)| {
        let mut after = blog();
        change(&mut after);
        changed_paths(Some(&read(&before)), &read(&after), &manifest())
    };
    assert!(diff(&|_| {}).is_empty());
    assert_eq!(
        diff(&|doc| doc["pages"][1]["blocks"][0]["props"]["title"] = json!("x")),
        ["/", "/blog/beans"]
    );
    assert_eq!(
        diff(&|doc| doc["pages"][3]["hidden"] = json!(false)),
        ["/", "/blog/draft"]
    );
    assert_eq!(
        diff(&|doc| doc["pages"][1]["hidden"] = json!(true)),
        ["/", "/blog/beans"]
    );
    // Nobody sees what changes in a hidden one, nor in what a listing does not show.
    assert!(diff(&|doc| doc["pages"][3]["blocks"][0]["props"]["title"] = json!("x")).is_empty());
    assert_eq!(
        diff(&|doc| doc["pages"][1]["seo"]["title"] = json!("x")),
        ["/blog/beans"]
    );
}

/// The SDK checks these same cases.
#[test]
fn agrees_with_the_sdk() {
    let cases: Value = serde_json::from_str(CASES).unwrap();
    for (name, block, field) in [("dates", (1, 0), "date"), ("limits", (0, 2), "posts")] {
        for case in cases[name].as_array().unwrap() {
            let mut doc = blog();
            doc["pages"][block.0]["blocks"][block.1]["props"][field] = case["value"].clone();
            assert_eq!(publish(&doc).is_empty(), case["valid"] == true, "{case}");
        }
    }
}
