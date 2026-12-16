//! Paquet hors ligne d'une bande dessinée (option 2).
//!
//! Le serveur prépare **une fois** un ZIP de lecture, mis en cache sur disque :
//!
//! - les planches redimensionnées à la largeur demandée, stockées sans
//!   compression (le navigateur les extrait directement, sans décompresser) ;
//! - un `manifest.json` qui décrit la version du paquet, la largeur et les
//!   entrées.
//!
//! C'est le traitement retenu pour les CBR : un navigateur ne sait pas lire un
//! RAR, mais il lit très bien ce ZIP. La génération lit l'archive source en une
//! seule passe, puis redimensionne les planches par lots avec Rayon, dont le
//! pool prend automatiquement le nombre de CPU disponibles. Les lots bornent
//! la mémoire utilisée par un gros livre.
//!
//! La clé du cache contient le chemin, la taille et la date du fichier source,
//! la largeur, la qualité et la version du format de paquet : remplacer le livre
//! ou changer la configuration produit un nouveau paquet, et l'ancien est
//! nettoyé.

use crate::config::Resize;
use crate::formats::{self, BookFormat, Format, Problem};
use crate::resize;
use rayon::prelude::*;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{BufWriter, Seek, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

/// Largeur par défaut d'un paquet hors ligne, en pixels.
pub const DEFAULT_WIDTH: u32 = 1200;

/// Version du format de paquet. À incrémenter quand son contenu change : les
/// anciens paquets ne sont alors plus réutilisés.
const VERSION: u32 = 1;

/// Construit le paquet s'il n'est pas déjà en cache, puis rend son chemin.
///
/// La fonction est bloquante (décodage d'images, lecture d'archive, écriture du
/// ZIP) : l'appelant l'exécute sur le pool bloquant.
pub fn ensure(
    book: &Path,
    rel: &str,
    format: Format,
    cache_dir: &Path,
    width: u32,
    settings: &Resize,
) -> Result<PathBuf, Problem> {
    let module = formats::module(format);
    if !module.paginated() {
        return Err(Problem::with("formats.no-pages", "format", module.id()));
    }

    let meta = std::fs::metadata(book).map_err(io_error)?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |elapsed| elapsed.as_secs());
    let output = cache_path(
        cache_dir,
        rel,
        meta.len(),
        modified,
        width,
        settings.quality,
        format.id(),
    );
    if output.is_file() {
        return Ok(output);
    }

    std::fs::create_dir_all(cache_dir).map_err(io_error)?;
    let name = output
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("bundle.zip");
    let temp = cache_dir.join(format!("{name}.part"));
    if let Err(error) = build(book, module, width, settings, &temp) {
        let _ = std::fs::remove_file(&temp);
        return Err(error);
    }
    if output.exists() {
        let _ = std::fs::remove_file(&output);
    }
    if let Err(error) = std::fs::rename(&temp, &output) {
        let _ = std::fs::remove_file(&temp);
        return Err(io_error(error));
    }
    prune_old(cache_dir, &source_key(rel), &output);
    Ok(output)
}

/// Chemin du paquet pour une version précise du livre et des réglages.
fn cache_path(
    cache_dir: &Path,
    rel: &str,
    size: u64,
    modified: u64,
    width: u32,
    quality: u8,
    format: &str,
) -> PathBuf {
    let source = source_key(rel);
    let variant = variant_key(format, size, modified, width, quality);
    cache_dir.join(format!("{source}-{variant}.zip"))
}

fn source_key(rel: &str) -> String {
    short_hash(rel.as_bytes())
}

fn variant_key(format: &str, size: u64, modified: u64, width: u32, quality: u8) -> String {
    let text = format!("{format}:{size}:{modified}:{width}:{quality}:{VERSION}");
    short_hash(text.as_bytes())
}

/// Empreinte courte et déterministe (16 octets de SHA-256 en hexadécimal).
fn short_hash(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(32);
    for byte in &digest[..16] {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

/// Retire les anciennes variantes du même livre (livre remplacé, réglage changé).
fn prune_old(cache_dir: &Path, source: &str, keep: &Path) {
    let prefix = format!("{source}-");
    let Ok(entries) = std::fs::read_dir(cache_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path == keep {
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if name.starts_with(&prefix) && (name.ends_with(".zip") || name.ends_with(".zip.part")) {
            let _ = std::fs::remove_file(path);
        }
    }
}

// ── Construction ─────────────────────────────────────────────────────────────

struct RawPage {
    index: usize,
    name: String,
    bytes: Vec<u8>,
}

struct PageOutcome {
    meta: PageMeta,
    bytes: Vec<u8>,
}

#[derive(Serialize)]
struct PageMeta {
    index: usize,
    entry: String,
    shrunk: bool,
    bytes: usize,
}

#[derive(Serialize)]
struct Manifest<'a> {
    version: u32,
    width: u32,
    quality: u8,
    pages: &'a [PageMeta],
}

/// Écrit le paquet complet dans `output` (fichier temporaire de préférence).
fn build(
    book: &Path,
    format: &dyn BookFormat,
    width: u32,
    settings: &Resize,
    output: &Path,
) -> Result<(), Problem> {
    let count = format
        .pages(book)?
        .filter(|pages| *pages > 0)
        .ok_or_else(|| Problem::with("formats.no-pages", "format", format.id()))?;
    let file = File::create(output).map_err(io_error)?;
    let mut zip = ZipWriter::new(BufWriter::new(file));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let batch_size = rayon::current_num_threads().max(1) * 2;
    let mut batch = Vec::with_capacity(batch_size);
    let mut metas = Vec::with_capacity(count);

    {
        let mut collect = |index: usize, name: String, bytes: Vec<u8>| -> Result<(), Problem> {
            batch.push(RawPage { index, name, bytes });
            if batch.len() >= batch_size {
                flush_batch(&mut batch, &mut zip, &mut metas, width, settings, options)?;
            }
            Ok(())
        };
        format.each_page(book, &mut collect)?;
    }
    flush_batch(&mut batch, &mut zip, &mut metas, width, settings, options)?;
    metas.sort_by_key(|meta| meta.index);

    let manifest = Manifest {
        version: VERSION,
        width,
        quality: settings.quality,
        pages: &metas,
    };
    let bytes = serde_json::to_vec(&manifest)
        .map_err(|error| Problem::with("io.error", "error", error.to_string()))?;
    zip.start_file("manifest.json", options)
        .map_err(zip_error)?;
    zip.write_all(&bytes).map_err(io_error)?;

    let mut buffered = zip.finish().map_err(zip_error)?;
    buffered.flush().map_err(io_error)?;
    Ok(())
}

/// Redimensionne un lot en parallèle puis l'écrit dans le ZIP.
fn flush_batch<W: Write + Seek>(
    batch: &mut Vec<RawPage>,
    zip: &mut ZipWriter<W>,
    metas: &mut Vec<PageMeta>,
    width: u32,
    settings: &Resize,
    options: SimpleFileOptions,
) -> Result<(), Problem> {
    if batch.is_empty() {
        return Ok(());
    }
    let pages: Vec<RawPage> = batch.drain(..).collect();
    let mut outcomes: Vec<PageOutcome> = pages
        .into_par_iter()
        .map(|page| produce_page(page, width, settings))
        .collect();
    outcomes.sort_by_key(|outcome| outcome.meta.index);
    for outcome in outcomes {
        zip.start_file(&outcome.meta.entry, options)
            .map_err(zip_error)?;
        zip.write_all(&outcome.bytes).map_err(io_error)?;
        metas.push(outcome.meta);
    }
    Ok(())
}

fn produce_page(page: RawPage, width: u32, settings: &Resize) -> PageOutcome {
    let RawPage {
        index,
        name,
        bytes: source,
    } = page;
    let shrunk = resize::shrink_page(&source, width, settings);
    let (bytes, is_shrunk, ext) = match shrunk {
        Some(bytes) => (bytes, true, "jpg".to_string()),
        None => (source, false, extension_of(&name)),
    };
    let entry = format!("pages/{index:06}.{ext}");
    let meta = PageMeta {
        index,
        entry: entry.clone(),
        shrunk: is_shrunk,
        bytes: bytes.len(),
    };
    PageOutcome { meta, bytes }
}

fn extension_of(name: &str) -> String {
    let ext = name
        .rsplit_once('.')
        .map_or("jpg", |(_, ext)| ext)
        .to_ascii_lowercase();
    if !ext.is_empty() && ext.chars().all(|c| c.is_ascii_alphanumeric()) {
        ext
    } else {
        "jpg".to_string()
    }
}

fn io_error(error: std::io::Error) -> Problem {
    Problem::with("io.error", "error", error.to_string())
}

fn zip_error(error: zip::result::ZipError) -> Problem {
    Problem::with("archive.unreadable", "error", error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::formats::Format;
    use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
    use std::io::Read;
    use std::path::Path;
    use zip::ZipArchive;

    fn jpeg(width: u32, height: u32) -> Vec<u8> {
        let mut image = RgbImage::new(width, height);
        for (x, y, pixel) in image.enumerate_pixels_mut() {
            *pixel = Rgb([
                (x * 7 % 256) as u8,
                (y * 5 % 256) as u8,
                ((x + y) % 256) as u8,
            ]);
        }
        let mut out = Vec::new();
        DynamicImage::ImageRgb8(image)
            .write_to(&mut std::io::Cursor::new(&mut out), ImageFormat::Jpeg)
            .unwrap();
        out
    }

    fn cbr(dir: &Path, pages: &[Vec<u8>]) -> PathBuf {
        let path = dir.join("livre.cbr");
        let mut zip = ZipWriter::new(File::create(&path).unwrap());
        for (index, bytes) in pages.iter().enumerate() {
            zip.start_file(format!("p{}.jpg", index + 1), SimpleFileOptions::default())
                .unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
        path
    }

    fn entries(path: &Path) -> Vec<String> {
        let mut archive = ZipArchive::new(File::open(path).unwrap()).unwrap();
        (0..archive.len())
            .map(|index| {
                archive
                    .by_index(index)
                    .unwrap()
                    .name()
                    .unwrap()
                    .into_owned()
            })
            .collect()
    }

    #[test]
    fn a_cbr_bundle_contains_resized_pages_and_manifest() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("cache");
        let book = cbr(dir.path(), &[jpeg(1600, 2000), jpeg(400, 600)]);

        let bundle = ensure(
            &book,
            "mangas/livre.cbr",
            Format::Cbr,
            &cache,
            1200,
            &Resize::default(),
        )
        .unwrap();
        assert!(bundle.is_file());
        assert_eq!(bundle.parent(), Some(cache.as_path()));

        let mut archive = ZipArchive::new(File::open(&bundle).unwrap()).unwrap();
        let manifest: serde_json::Value = {
            let mut file = archive.by_name("manifest.json").unwrap();
            let mut body = String::new();
            file.read_to_string(&mut body).unwrap();
            serde_json::from_str(&body).unwrap()
        };
        assert_eq!(manifest["version"], VERSION);
        assert_eq!(manifest["width"], 1200);
        assert_eq!(manifest["quality"], 80);
        let pages = manifest["pages"].as_array().unwrap();
        assert_eq!(pages.len(), 2);
        assert_eq!(pages[0]["entry"], "pages/000000.jpg");
        assert_eq!(pages[0]["shrunk"], true);
        assert_eq!(pages[1]["entry"], "pages/000001.jpg");
        assert_eq!(pages[1]["shrunk"], false);

        let mut wide = Vec::new();
        archive
            .by_name("pages/000000.jpg")
            .unwrap()
            .read_to_end(&mut wide)
            .unwrap();
        let decoded = image::load_from_memory(&wide).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (1200, 1500));

        let mut narrow = Vec::new();
        archive
            .by_name("pages/000001.jpg")
            .unwrap()
            .read_to_end(&mut narrow)
            .unwrap();
        assert_eq!(narrow, jpeg(400, 600));
        assert!(entries(&bundle).iter().all(|name| !name.ends_with('/')));
    }

    #[test]
    fn the_bundle_is_reused_and_replaced_with_the_book() {
        let dir = tempfile::tempdir().unwrap();
        let cache = dir.path().join("cache");
        let book = cbr(dir.path(), &[jpeg(1600, 2000), jpeg(400, 600)]);
        let settings = Resize::default();

        let first = ensure(&book, "livre.cbr", Format::Cbr, &cache, 1200, &settings).unwrap();
        let again = ensure(&book, "livre.cbr", Format::Cbr, &cache, 1200, &settings).unwrap();
        assert_eq!(first, again);

        // Même chemin, livre remplacé : un nouveau paquet remplace l'ancien.
        cbr(
            dir.path(),
            &[jpeg(1600, 2000), jpeg(400, 600), jpeg(400, 600)],
        );
        let replaced = ensure(&book, "livre.cbr", Format::Cbr, &cache, 1200, &settings).unwrap();
        assert_ne!(first, replaced);
        assert!(!first.exists());
        let archives = std::fs::read_dir(&cache)
            .unwrap()
            .flatten()
            .filter(|entry| entry.path().extension().and_then(|ext| ext.to_str()) == Some("zip"))
            .count();
        assert_eq!(archives, 1);
    }

    #[test]
    fn a_non_paginated_format_has_no_bundle() {
        let dir = tempfile::tempdir().unwrap();
        let book = cbr(dir.path(), &[jpeg(400, 600)]);
        let error = ensure(
            &book,
            "livre.cbr",
            Format::Epub,
            &dir.path().join("cache"),
            1200,
            &Resize::default(),
        )
        .unwrap_err();
        assert_eq!(error, Problem::with("formats.no-pages", "format", "epub"));
    }
}
