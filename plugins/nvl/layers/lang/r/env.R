# The R layer's env hook for /work:
# Rscript env.R <setup|describe|clean> <task dir> [<TMPDIR>]
#
# Setup gives the env a task library of symlinks to the baseline (user)
# library. It also writes an .Rprofile and an .Renviron, which R reads when
# it starts from the task root: the first puts the library first, the second
# sets the env's TMPDIR, which work.py makes and passes to setup.
# Describe prints the lines that `work info` and `work continue` add.
# Clean prints the removal commands the env needs beyond `rm -rf` of the
# task dir and its TMPDIR: the link in /tmp that an older env has.

args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 2L) {
  stop("Usage: Rscript env.R <setup|describe|clean> <task dir>")
}

action <- args[[1L]]
task_dir <- args[[2L]]
library_dir <- file.path(task_dir, "library")

setup <- function() {

  dir.create(library_dir)

  baseline <- .libPaths()[[1L]]
  for (pkg in list.dirs(baseline, full.names = TRUE, recursive = FALSE)) {
    file.symlink(pkg, file.path(library_dir, basename(pkg)))
  }

  # R reads .Renviron from its working directory before it creates the
  # session tempdir, so R started from the task root writes its temp files
  # into the env's TMPDIR.
  writeLines(sprintf("TMPDIR=%s", args[[3L]]), file.path(task_dir, ".Renviron"))

  # The task's .Renviron and .Rprofile shadow the user's, so load those
  # back, after the task library is in place: whatever ~/.Rprofile loads must
  # come from it, or the baseline version of a package under work gets in
  # first.
  writeLines(
    c(
      sprintf('.libPaths("%s")', library_dir),
      'if (file.exists("~/.Renviron")) readRenviron("~/.Renviron")',
      'if (file.exists("~/.Rprofile")) source("~/.Rprofile")'
    ),
    file.path(task_dir, ".Rprofile")
  )

  cat("Task library at ", library_dir, "\n", sep = "")
  cat("Start R from ", task_dir, " to use the task library.\n", sep = "")
}

describe <- function() {
  cat("Library: ", library_dir, "\n", sep = "")
  cat("R env:   start R from ", task_dir, "\n", sep = "")
}

# An older env's .Renviron names a link in /tmp that leads to scratch/. The
# caller removes the directory that a newer env names.
clean <- function() {

  renviron <- file.path(task_dir, ".Renviron")
  if (!file.exists(renviron)) return(invisible())

  tmp_dir <- sub(
    "^TMPDIR=", "", grep("^TMPDIR=", readLines(renviron), value = TRUE)
  )

  # Sys.readlink() returns NA for a path that does not exist.
  if (length(tmp_dir) && isTRUE(nzchar(Sys.readlink(tmp_dir), keepNA = TRUE))) {
    cat("  rm ", tmp_dir, "\n", sep = "")
  }
}

switch(
  action,
  setup = setup(),
  describe = describe(),
  clean = clean(),
  stop("Unknown action: ", action)
)
