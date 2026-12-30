//! Sections kept to use them again, on any page.

use inkrivet_core::{Block, Role, validate_block};

use crate::{Actor, Cms, Error, SectionStore};

/// They are all returned at once: with more, nobody would find theirs.
pub(crate) const MAX_SECTIONS: u32 = 100;
pub(crate) const MAX_SECTION_NAME: usize = 80;

#[derive(Debug, Clone, PartialEq)]
pub struct SavedSection {
    pub id: i64,
    pub name: String,
    /// Whether the site still accepts it: its code may have changed since it was saved.
    pub usable: bool,
    pub block: Block,
}

impl<S: SectionStore, M> Cms<S, M> {
    /// All of them, newest first.
    pub async fn sections(&self, actor: &Actor) -> Result<Vec<SavedSection>, Error> {
        actor.require(Role::Editor)?;
        let sections = self.store.sections().await?.into_iter();
        sections
            .map(|section| {
                let block =
                    Block::from_json(&section.json).map_err(|error| Error::Store(error.into()))?;
                Ok(SavedSection {
                    id: section.id,
                    name: section.name,
                    usable: validate_block(&block, &self.manifest).is_empty(),
                    block,
                })
            })
            .collect()
    }

    /// Keeps a copy of a section. It may be incomplete, like in a draft.
    pub async fn save_section(
        &self,
        actor: &Actor,
        name: &str,
        block: Block,
    ) -> Result<SavedSection, Error> {
        actor.require(Role::Editor)?;
        let name = section_name(name)?;
        let issues = validate_block(&block, &self.manifest);
        if !issues.is_empty() {
            return Err(Error::Invalid(issues));
        }
        let json = block.to_json()?;
        let id = self
            .store
            .insert_section(name, &json, &actor.id, MAX_SECTIONS)
            .await?;
        Ok(SavedSection {
            id: id.ok_or(Error::TooManySections)?,
            name: name.into(),
            usable: true,
            block,
        })
    }

    pub async fn rename_section(&self, actor: &Actor, id: i64, name: &str) -> Result<(), Error> {
        actor.require(Role::Editor)?;
        found(self.store.rename_section(id, section_name(name)?).await?)
    }

    /// The copies already on the pages stay as they are.
    pub async fn delete_section(&self, actor: &Actor, id: i64) -> Result<(), Error> {
        actor.require(Role::Editor)?;
        found(self.store.delete_section(id).await?)
    }
}

fn section_name(name: &str) -> Result<&str, Error> {
    let name = name.trim();
    let valid = (1..=MAX_SECTION_NAME).contains(&name.chars().count());
    valid.then_some(name).ok_or(Error::InvalidSectionName)
}

fn found(exists: bool) -> Result<(), Error> {
    exists.then_some(()).ok_or(Error::SectionNotFound)
}
