#!/usr/bin/env Rscript
# Read-only pre-flight report for a CRAN release.
# Usage: Rscript preflight.R <package-dir>
# Prints one "key: value" line per fact; the release skill says what each means.

args <- commandArgs(trailingOnly = TRUE)
dir <- normalizePath(if (length(args)) args[[1]] else ".", mustWork = TRUE)
file <- file.path(dir, "DESCRIPTION")
field <- function(name) desc::desc_get_field(name, default = NA, file = file)
say <- function(key, ...) cat(sprintf("%-14s", paste0(key, ":")), ..., "\n", sep = "")

pkg <- field("Package")
av <- available.packages(repos = "https://cloud.r-project.org")

# Where the package stands with CRAN
cran <- if (pkg %in% rownames(av)) av[pkg, "Version"] else ""
page <- tryCatch(
  readLines(sprintf("https://cran.r-project.org/src/contrib/Archive/%s/", pkg), warn = FALSE),
  error = function(e) character(), warning = function(w) character()
)
pat <- sprintf("%s_[^\"]+\\.tar\\.gz", gsub(".", "\\.", pkg, fixed = TRUE))
vers <- sub(sprintf("^%s_", pkg), "", sub("\\.tar\\.gz$", "", unlist(regmatches(page, gregexpr(pat, page)))))
archived <- if (length(vers)) as.character(max(package_version(unique(vers)))) else ""
status <- if (nzchar(cran)) "on CRAN" else if (nzchar(archived)) "archived" else "first release"
say("package", pkg)
say("version", field("Version"))
say("cran", cran)
say("archived", archived)
say("last", if (nzchar(cran)) cran else archived)
say("status", status)
if (status == "archived") {
  idx <- tryCatch(readLines(sprintf("https://cran.r-project.org/web/packages/%s/index.html", pkg), warn = FALSE),
                  error = function(e) character(), warning = function(w) character())
  why <- grep("Archived on", gsub("<[^>]*>", "", idx), value = TRUE)
  say("archival", if (length(why)) trimws(why[[1]]) else "(reason not found on the package page)")
}

# Gate 1: the maintainer
say("maintainer", desc::desc_get_maintainer(file = file))

# Gate 2: every hard dependency on CRAN, at the version asked for
deps <- desc::desc_get_deps(file = file)
deps <- deps[deps$type %in% c("Depends", "Imports", "LinkingTo") &
               !deps$package %in% c("R", rownames(installed.packages(priority = "base"))), ]
met <- function(p, v) {
  if (!p %in% rownames(av)) return(FALSE)
  if (v == "*") return(TRUE)
  do.call(sub(" .*", "", v), list(package_version(av[p, "Version"]), package_version(sub(".* ", "", v))))
}
bad <- deps[!mapply(met, deps$package, deps$version), , drop = FALSE]
if (nrow(bad)) {
  bad$cran <- unname(av[match(bad$package, rownames(av)), "Version"])
  say("deps", "BLOCKED - not satisfiable from CRAN:")
  print(bad, row.names = FALSE)
} else {
  say("deps", "ok - every hard dependency is on CRAN at the version asked for")
}
say("remotes", if (is.na(field("Remotes"))) "none" else gsub("\\s+", " ", field("Remotes")))

# Gate 3: released by hand, not by fledge
news <- file.path(dir, "NEWS.md")
first <- if (file.exists(news)) readLines(news, n = 1, warn = FALSE) else ""
say("news", if (!file.exists(news)) "no NEWS.md" else if (grepl("fledge", first)) "FLEDGE - released through fledge" else first)

# Facts later steps read
rox <- c(field("Config/roxygen2/version"), field("RoxygenNote"))
say("roxygen", "pinned ", if (all(is.na(rox))) "none" else rox[!is.na(rox)][[1]],
    ", installed ", tryCatch(as.character(packageVersion("roxygen2")), error = function(e) "none"))
say("compiled", if (dir.exists(file.path(dir, "src")) || !is.na(field("LinkingTo"))) "yes" else "no")
say("tex", if (nzchar(Sys.which("pdflatex"))) "yes" else "no")
say("language", if (is.na(field("Language"))) "(none, read as en-US)" else field("Language"))
say("spelling", if (file.exists(file.path(dir, "tests", "spelling.R"))) "tests/spelling.R" else "no spelling test")
rev <- tools::package_dependencies(pkg, db = av, reverse = TRUE, which = "most")[[1]]
say("revdeps", if (!length(rev)) "none on CRAN" else
  paste0(length(rev), ": ", paste(head(rev, 10), collapse = ", "), if (length(rev) > 10) ", ..."))
wf <- list.files(file.path(dir, ".github", "workflows"), pattern = "\\.ya?ml$", full.names = TRUE)
hits <- function(re) basename(wf[vapply(wf, function(f) any(grepl(re, readLines(f, warn = FALSE))), logical(1))])
gate <- hits("release-gate")
say("release-gate", if (length(gate)) paste(gate, collapse = ", ") else "none")
rel <- hits("^[[:space:]]*release:")
say("on-release", if (length(rel)) paste(rel, collapse = ", ") else "none")
pd <- list.files(dir, pattern = "^_pkgdown\\.ya?ml$", full.names = TRUE)
say("pkgdown-dev", if (length(pd) && any(grepl("^development:", readLines(pd[[1]], warn = FALSE)))) "development: block present" else "none")
