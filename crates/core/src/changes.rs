use std::collections::{BTreeMap, BTreeSet};

use crate::collection::{listed, listings};
use crate::language::path_in;
use crate::public::path_of;
use crate::{Document, Manifest, NavItem, Page};

/// Paths whose public result changes when going from `before` to `after`, in order.
/// Includes redirects and paths that stop existing.
pub fn changed_paths(
    before: Option<&Document>,
    after: &Document,
    manifest: &Manifest,
) -> Vec<String> {
    let Some(before) = before else {
        return routes(after).into_keys().collect();
    };
    // The theme, its style, the globals and the menu paths show up on every page.
    let everywhere = before.theme != after.theme
        || before.style != after.style
        || shared(before) != shared(after)
        || before.languages != after.languages
        || menu(before) != menu(after);

    let (old, new) = (routes(before), routes(after));
    let paths: BTreeSet<&str> = old.keys().chain(new.keys()).map(String::as_str).collect();
    paths
        .into_iter()
        .filter(|path| match (old.get(*path), new.get(*path)) {
            (Some(Route::Page(a)), Some(Route::Page(b))) => {
                let (a, b) = (&before.pages[*a], &after.pages[*b]);
                everywhere || a != b || !same_listings(before, a, after, b, manifest)
            }
            (Some(Route::Redirect(a)), Some(Route::Redirect(b))) => a != b,
            _ => true,
        })
        .map(Into::into)
        .collect()
}

/// Whether the entries listed on a page that did not change are still the same.
fn same_listings(
    before: &Document,
    old: &Page,
    after: &Document,
    new: &Page,
    manifest: &Manifest,
) -> bool {
    let mut blocks = new.blocks.iter().filter(|block| block.visible);
    blocks.all(|block| {
        listings(manifest, block).all(|(field, collection)| {
            let limit = block.props.get(field);
            let old = listed(before, collection, old, limit).into_iter();
            let new = listed(after, collection, new, limit).into_iter();
            old.map(|(entry, block)| (&entry.path, &block.props))
                .eq(new.map(|(entry, block)| (&entry.path, &block.props)))
        })
    })
}

enum Route<'a> {
    /// Position in `pages`.
    Page(usize),
    /// Current path of the target page.
    Redirect(Option<&'a str>),
}

/// In every language visitors can see.
fn routes(document: &Document) -> BTreeMap<String, Route<'_>> {
    let mut routes = BTreeMap::new();
    let others = document.visible_languages().map(Some);
    for language in std::iter::once(None).chain(others) {
        for redirect in &document.redirects {
            let target = path_of(document, &redirect.page_id);
            routes.insert(path_in(&redirect.from, language), Route::Redirect(target));
        }
        let pages = document.pages.iter().enumerate();
        for (i, page) in pages.filter(|(_, page)| !page.hidden) {
            routes.insert(path_in(&page.path, language), Route::Page(i));
        }
    }
    routes
}

/// The globals without the menu.
fn shared(document: &Document) -> impl PartialEq + '_ {
    let globals = &document.globals;
    (&globals.name, &globals.footer, &globals.translations)
}

/// The links visitors see, with the current path of those to a page.
fn menu(document: &Document) -> Vec<(&NavItem, Option<&str>)> {
    let items = document.globals.navigation.iter();
    items
        .map(|item| {
            let id = item.page_id.as_deref();
            (item, id.and_then(|id| path_of(document, id)))
        })
        .filter(|(item, path)| item.page_id.is_none() || path.is_some())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Page, PageTexts, Redirect};

    fn manifest() -> Manifest {
        let json = include_str!("../../../contracts/blocks/loma-cafe.manifest.json");
        Manifest::from_json(json).unwrap()
    }

    fn seed() -> Document {
        let json = include_str!("../../../contracts/fixtures/loma-cafe.document.json");
        let mut doc = Document::from_json(json).unwrap();
        // Three pages; only the home page is in the menu.
        for (id, path) in [("pg_tastings", "/tastings"), ("pg_history", "/history")] {
            let page = Page {
                id: id.into(),
                path: path.into(),
                blocks: vec![],
                ..doc.pages[0].clone()
            };
            doc.pages.push(page);
        }
        doc
    }

    fn diff(change: impl FnOnce(&mut Document)) -> Vec<String> {
        let before = seed();
        let mut after = seed();
        change(&mut after);
        changed_paths(Some(&before), &after, &manifest())
    }

    #[test]
    fn a_draft_and_its_link_change_nothing() {
        let before = seed();
        let mut after = seed();
        after.pages.push(Page {
            id: "pg_x".into(),
            path: "/x".into(),
            hidden: true,
            ..after.pages[1].clone()
        });
        after.globals.navigation.push(NavItem {
            page_id: Some("pg_x".into()),
            id: None,
            href: None,
            label: "X".into(),
            translations: Default::default(),
        });
        assert!(changed_paths(Some(&before), &after, &manifest()).is_empty());
        after.pages[3].hidden = false;
        let all = changed_paths(Some(&before), &after, &manifest());
        assert_eq!(all, ["/", "/history", "/tastings", "/x"]);
    }

    #[test]
    fn first_release_changes_everything() {
        assert_eq!(
            changed_paths(None, &seed(), &manifest()),
            ["/", "/history", "/tastings"]
        );
        assert!(diff(|_| {}).is_empty());
    }

    #[test]
    fn a_page_only_affects_itself() {
        assert_eq!(diff(|d| d.pages[1].seo.title = "x".into()), ["/tastings"]);
        assert_eq!(diff(|d| drop(d.pages.remove(1))), ["/tastings"]);
        // The order of the pages is not visible on the site.
        assert!(diff(|d| d.pages.swap(1, 2)).is_empty());
    }

    #[test]
    fn renaming_reports_both_urls_and_redirects_to_it() {
        let rename = |d: &mut Document| d.pages[1].path = "/events".into();
        assert_eq!(diff(rename), ["/events", "/tastings"]);

        let mut before = seed();
        before.redirects.push(Redirect {
            from: "/old".into(),
            page_id: "pg_tastings".into(),
        });
        let mut after = before.clone();
        rename(&mut after);
        let changed = changed_paths(Some(&before), &after, &manifest());
        assert_eq!(changed, ["/events", "/old", "/tastings"]);
    }

    #[test]
    fn another_language_has_the_same_pages() {
        let spanish = |d: &mut Document| {
            for language in &mut d.languages {
                language.visible = language.code == "es";
            }
        };
        assert_eq!(
            diff(spanish),
            [
                "/",
                "/es",
                "/es/history",
                "/es/tastings",
                "/history",
                "/tastings"
            ]
        );
        let mut before = seed();
        spanish(&mut before);
        let mut after = before.clone();
        after.pages[1]
            .translations
            .insert("es".into(), PageTexts::default());
        let changed = changed_paths(Some(&before), &after, &manifest());
        assert_eq!(changed, ["/es/tastings", "/tastings"]);
    }

    #[test]
    fn globals_and_menu_urls_affect_every_page() {
        let all = ["/", "/history", "/tastings"];
        assert_eq!(diff(|d| d.globals.footer = "x".into()), all);
        let style = |d: &mut Document| drop(d.style.insert("palette".into(), "cocoa".into()));
        assert_eq!(diff(style), all);

        let mut before = seed();
        before.globals.navigation.push(NavItem {
            page_id: Some("pg_tastings".into()),
            id: None,
            href: None,
            label: "Tastings".into(),
            translations: BTreeMap::new(),
        });
        let mut after = before.clone();
        after.pages[1].path = "/z".into();
        let changed = changed_paths(Some(&before), &after, &manifest());
        assert_eq!(changed, ["/", "/history", "/tastings", "/z"]);
    }
}
