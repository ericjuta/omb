//! `#[napi]` that leaves its item alone, and takes away the `#[napi(...)]` marks inside of it.
use proc_macro::{Group, TokenStream, TokenTree};

#[proc_macro_attribute]
pub fn napi(_arguments: TokenStream, item: TokenStream) -> TokenStream { without_marks(item) }

fn is_mark(group: &Group) -> bool {
	matches!(group.stream().into_iter().next(), Some(TokenTree::Ident(name)) if name.to_string() == "napi")
}

fn without_marks(tokens: TokenStream) -> TokenStream {
	let mut out: Vec<TokenTree> = Vec::new();
	let mut tokens = tokens.into_iter().peekable();
	while let Some(token) = tokens.next() {
		if let TokenTree::Punct(punct) = &token
			&& punct.as_char() == '#'
			&& let Some(TokenTree::Group(group)) = tokens.peek()
			&& is_mark(group)
		{
			tokens.next();
			continue;
		}
		out.push(match token {
			TokenTree::Group(group) => {
				let mut inner = Group::new(group.delimiter(), without_marks(group.stream()));
				inner.set_span(group.span());
				TokenTree::Group(inner)
			},
			other => other,
		});
	}
	out.into_iter().collect()
}
