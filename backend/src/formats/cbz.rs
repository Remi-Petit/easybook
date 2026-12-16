//! Bande dessinée ZIP (`.cbz`) : une archive d'images, une page par image.
//!
//! Le conteneur réel est détecté par [`super::comic`] (ZIP ou RAR) : un fichier
//! `.cbz` qui contient un RAR se lit aussi — l'extension n'est pas une preuve.

use std::path::Path;

use crate::formats::{BookFormat, Problem, comic};

/// Format CBZ, tel que l'enregistre [`super::module`].
pub struct Cbz;

/// Instance unique du format.
pub static CBZ: Cbz = Cbz;

impl BookFormat for Cbz {
    fn id(&self) -> &'static str {
        "cbz"
    }

    fn pages(&self, path: &Path) -> Result<Option<usize>, Problem> {
        Ok(Some(comic::pages(path)?.len()))
    }

    fn cover(&self, path: &Path) -> Option<Vec<u8>> {
        // Convention du format : la première page est la couverture.
        comic::page(path, 0).ok().map(|(_, bytes)| bytes)
    }

    fn page(&self, path: &Path, index: usize) -> Result<(String, Vec<u8>), Problem> {
        comic::page(path, index)
    }

    fn paginated(&self) -> bool {
        true
    }

    fn each_page(
        &self,
        path: &Path,
        visit: &mut dyn FnMut(usize, String, Vec<u8>) -> Result<(), Problem>,
    ) -> Result<(), Problem> {
        comic::each_page(path, visit)
    }
}
