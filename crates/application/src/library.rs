//! The panel's image library.

use inkrivet_core::Role;

use crate::part::part;
use crate::{Actor, Cms, Error, LibraryImage, LibraryStore};

/// How many images are returned at a time: several rows of the panel's grid.
const LIBRARY_PAGE: usize = 60;

/// One part of the library, newest image first.
#[derive(Debug, PartialEq)]
pub struct Library {
    pub images: Vec<LibraryImage>,
    /// Which image to continue from. `None` if there are no more.
    pub next: Option<String>,
}

impl<S: LibraryStore, M> Cms<S, M> {
    pub async fn library(&self, actor: &Actor, before: Option<&str>) -> Result<Library, Error> {
        actor.require(Role::Editor)?;
        let images = self.store.library(before, LIBRARY_PAGE as u32 + 1).await?;
        let (images, next) = part(images, LIBRARY_PAGE, |image| image.public.id.clone());
        Ok(Library { images, next })
    }

    /// One specific image, even if it can no longer be picked.
    pub async fn library_image(&self, actor: &Actor, id: &str) -> Result<LibraryImage, Error> {
        actor.require(Role::Editor)?;
        let image = self.store.library_image(id).await?;
        image.ok_or(Error::ImageNotFound)
    }
}
