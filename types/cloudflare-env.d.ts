// The template's D1 binding is optional; the live food-wheel service uses SQLite.
declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
  }
}
