# The R layer's env hook for /work: Rscript env.R <setup|describe|clean> <task dir>
#
# Setup gives the env a task library of symlinks to the baseline (user)
# library. It also writes an .Rprofile and an .Renviron, which R reads when
# it starts from the task root: the first puts the library first, the second
# puts temp files in scratch/.
# Describe prints the lines that `work info` and `work continue` add.
# Clean prints the removal commands the env needs beyond `rm -rf` of the
# task dir: the TMPDIR link in /tmp.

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
  # into scratch/. It gets there through a short link in /tmp. Chromium puts
  # a lock socket under TMPDIR, and a socket path holds at most 107
  # characters. E2e test setups can nest Chromium's TMPDIR two levels under
  # R's tempdir, so a TMPDIR inside the task is too long for Chromium.
  tmp_link <- tempfile("tk-", tmpdir = "/tmp")

  if (!file.symlink(file.path(task_dir, "scratch"), tmp_link)) {
    stop("Could not link ", tmp_link, " to the task's scratch/")
  }

  writeLines(sprintf("TMPDIR=%s", tmp_link), file.path(task_dir, ".Renviron"))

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

# The TMPDIR link that setup puts in /tmp; an env older than it points
# TMPDIR inside the task, which the caller's rm -rf covers.
clean <- function() {

  renviron <- file.path(task_dir, ".Renviron")
  if (!file.exists(renviron)) return(invisible())

  tmp_dir <- sub(
    "^TMPDIR=", "", grep("^TMPDIR=", readLines(renviron), value = TRUE)
  )

  if (length(tmp_dir) && nzchar(Sys.readlink(tmp_dir))) {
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
