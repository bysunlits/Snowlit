use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use pulldown_cmark::{CodeBlockKind, Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use syntect::html::{ClassStyle, ClassedHTMLGenerator};
use syntect::parsing::SyntaxSet;
use syntect::util::LinesWithEndings;

use crate::models::TocItem;

static SYNTAX_SET: OnceLock<SyntaxSet> = OnceLock::new();

fn syntax_set() -> &'static SyntaxSet {
    SYNTAX_SET.get_or_init(SyntaxSet::load_defaults_newlines)
}

#[derive(Debug, Clone)]
pub struct RenderedMarkdown {
    pub html: String,
    pub toc: Vec<TocItem>,
    pub reading_minutes: i64,
}

pub fn render_markdown(md: &str) -> RenderedMarkdown {
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_FOOTNOTES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);
    opts.insert(Options::ENABLE_TASKLISTS);

    let parser = Parser::new_ext(md, opts);
    let mut events_out: Vec<Event<'_>> = Vec::new();
    let mut toc: Vec<TocItem> = Vec::new();
    let mut used_ids: HashMap<String, usize> = HashMap::new();

    let mut in_heading: Option<HeadingLevel> = None;
    let mut heading_text = String::new();
    let mut heading_events: Vec<Event<'_>> = Vec::new();

    let mut in_code_block = false;
    let mut code_lang = String::new();
    let mut code_buf = String::new();
    let mut code_block_idx: usize = 0;

    for event in parser {
        if in_code_block {
            match event {
                Event::End(TagEnd::CodeBlock) => {
                    code_block_idx += 1;
                    let html = render_frosted_code_block(&code_lang, &code_buf, code_block_idx);
                    events_out.push(Event::Html(html.into()));
                    in_code_block = false;
                    code_lang.clear();
                    code_buf.clear();
                }
                Event::Text(t) | Event::Code(t) => {
                    code_buf.push_str(&t);
                }
                _ => {}
            }
            continue;
        }

        if let Some(level) = in_heading {
            match event {
                Event::End(TagEnd::Heading(_)) => {
                    let level_num = heading_level_num(level);
                    let title = heading_text.trim().to_string();
                    if level_num == 2 || level_num == 3 {
                        let id = unique_heading_id(&title, toc.len() + 1, &mut used_ids);
                        toc.push(TocItem {
                            id: id.clone(),
                            title: title.clone(),
                            level: level_num,
                        });
                        let open = format!("<h{lvl} id=\"{id}\">", lvl = level_num, id = id);
                        events_out.push(Event::Html(open.into()));
                        events_out.append(&mut heading_events);
                        events_out.push(Event::Html(format!("</h{}>", level_num).into()));
                    } else {
                        events_out.push(Event::Start(Tag::Heading {
                            level,
                            id: None,
                            classes: vec![],
                            attrs: vec![],
                        }));
                        events_out.append(&mut heading_events);
                        events_out.push(Event::End(TagEnd::Heading(level)));
                    }
                    in_heading = None;
                    heading_text.clear();
                }
                other => {
                    if let Event::Text(ref t) | Event::Code(ref t) = other {
                        heading_text.push_str(t);
                    }
                    heading_events.push(other);
                }
            }
            continue;
        }

        match event {
            Event::Start(Tag::Heading { level, .. }) => {
                in_heading = Some(level);
                heading_text.clear();
                heading_events.clear();
            }
            Event::Start(Tag::CodeBlock(kind)) => {
                in_code_block = true;
                code_buf.clear();
                code_lang = match kind {
                    CodeBlockKind::Fenced(info) => info.trim().to_string(),
                    CodeBlockKind::Indented => String::new(),
                };
            }
            other => events_out.push(other),
        }
    }

    let mut raw_html = String::with_capacity(md.len() * 2);
    pulldown_cmark::html::push_html(&mut raw_html, events_out.into_iter());

    let final_html = sanitize_html(&raw_html);

    RenderedMarkdown {
        html: final_html,
        toc,
        reading_minutes: estimate_reading_minutes(md),
    }
}

fn sanitize_html(raw: &str) -> String {
    let mut builder = ammonia::Builder::default();
    builder.add_tags(["button", "div", "span", "pre", "code"]);
    builder.add_generic_attributes(["class", "id", "data-code-id"]);

    let mut btn_attrs = HashSet::new();
    btn_attrs.insert("type");
    btn_attrs.insert("data-code-id");
    builder.add_tag_attributes("button", btn_attrs);

    let mut img_attrs = HashSet::new();
    img_attrs.insert("loading");
    img_attrs.insert("decoding");
    builder.add_tag_attributes("img", img_attrs);

    builder.clean(raw).to_string()
}

fn render_frosted_code_block(info: &str, code: &str, idx: usize) -> String {
    // Support optional "lang title=path/to/file.rs" info string
    let mut parts = info.split_whitespace();
    let lang_token = parts.next().unwrap_or("text");
    let mut filename = String::new();
    for part in parts {
        if let Some(title) = part.strip_prefix("title=") {
            filename = title.to_string();
        }
    }

    let ss = syntax_set();
    let syntax = ss
        .find_syntax_by_token(lang_token)
        .or_else(|| match lang_token.to_lowercase().as_str() {
            "golang" => ss.find_syntax_by_token("go"),
            "rs" | "rust" => ss.find_syntax_by_token("rs"),
            "ts" | "tsx" => ss.find_syntax_by_token("js"),
            "sh" | "bash" | "zsh" => ss.find_syntax_by_token("sh"),
            "pgsql" | "postgresql" => ss.find_syntax_by_token("sql"),
            _ => None,
        })
        .unwrap_or_else(|| ss.find_syntax_plain_text());

    let mut highlighted_lines = String::new();
    for (i, line) in LinesWithEndings::from(code).enumerate() {
        let mut html_gen = ClassedHTMLGenerator::new_with_class_style(
            syntax,
            ss,
            ClassStyle::SpacedPrefixed { prefix: "syn-" },
        );
        let _ = html_gen.parse_html_for_line_which_includes_newline(line);
        let line_html = html_gen.finalize();
        let trimmed_line = line_html.trim_end_matches('\n').trim_end_matches('\r');
        highlighted_lines.push_str(&format!(
            "<div class=\"code-line\"><span class=\"text-slate-400 select-none\">{num:02}</span><span>{content}</span></div>",
            num = i + 1,
            content = trimmed_line
        ));
    }

    let label = if filename.is_empty() {
        lang_token.to_string()
    } else {
        filename
    };
    let code_id = format!("code-block-{}", idx);
    let lang_badge = escape_html(lang_token);
    let header_title = escape_html(&label);

    format!(
        r#"<div class="frosted-code-block"><div class="frosted-code-header px-4 py-2.5 flex items-center justify-between text-xs font-mono-code"><div class="flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full bg-slate-300/90"></span><span class="w-2.5 h-2.5 rounded-full bg-amber-300/80"></span><span class="w-2.5 h-2.5 rounded-full bg-cyan-400/80"></span><span class="text-slate-600 ml-1">{header_title}</span></div><div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded bg-cyan-700/10 text-[#1b697e] text-[10.5px]">{lang_badge}</span><button type="button" class="copy-code-btn px-2.5 py-0.5 rounded-md bg-white/85 hover:bg-white border border-slate-200/80 text-slate-700 transition-all" data-code-id="{code_id}">复制代码</button></div></div><pre id="{code_id}" class="font-mono-code text-[12.5px] sm:text-[13px] overflow-x-auto py-3 m-0"><code class="block-code">{lines}</code></pre></div>"#,
        header_title = header_title,
        lang_badge = lang_badge,
        code_id = code_id,
        lines = highlighted_lines
    )
}

fn heading_level_num(level: HeadingLevel) -> u8 {
    match level {
        HeadingLevel::H1 => 1,
        HeadingLevel::H2 => 2,
        HeadingLevel::H3 => 3,
        HeadingLevel::H4 => 4,
        HeadingLevel::H5 => 5,
        HeadingLevel::H6 => 6,
    }
}

fn unique_heading_id(title: &str, fallback_idx: usize, used: &mut HashMap<String, usize>) -> String {
    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in title.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-');
    let base = if trimmed.len() >= 3 {
        format!("sec-{}", trimmed)
    } else {
        format!("sec-{}", fallback_idx)
    };
    let count = used.entry(base.clone()).or_insert(0);
    *count += 1;
    if *count == 1 {
        base
    } else {
        format!("{}-{}", base, count)
    }
}

pub fn estimate_reading_minutes(md: &str) -> i64 {
    let mut cjk_chars: usize = 0;
    let mut latin_words: usize = 0;
    let mut in_word = false;

    for ch in md.chars() {
        if ('\u{4E00}'..='\u{9FFF}').contains(&ch) {
            cjk_chars += 1;
            in_word = false;
        } else if ch.is_ascii_alphanumeric() {
            if !in_word {
                latin_words += 1;
                in_word = true;
            }
        } else {
            in_word = false;
        }
    }

    let mins = (cjk_chars as f64 / 360.0) + (latin_words as f64 / 220.0);
    (mins.ceil() as i64).max(1)
}

pub fn slugify(input: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if (ch == '-' || ch == '_' || ch.is_whitespace()) && !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    let cleaned = out.trim_matches('-').to_string();
    if cleaned.is_empty() {
        format!("post-{}", chrono::Utc::now().timestamp())
    } else {
        cleaned
    }
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_markdown_toc_and_xss_sanitization() {
        let md = r#"
## 1. Hello World

<script>alert('xss')</script>
<img src="x" onerror="alert(1)" />

```rust title=main.rs
fn main() {
    println!("hi");
}
```
"#;
        let rendered = render_markdown(md);
        assert_eq!(rendered.toc.len(), 1);
        assert!(!rendered.html.contains("<script>"));
        assert!(!rendered.html.contains("onerror"));
        assert!(rendered.html.contains("frosted-code-block"));
        assert!(rendered.html.contains("main.rs"));
    }
}
