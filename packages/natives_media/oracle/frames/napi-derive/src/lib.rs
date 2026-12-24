use proc_macro::TokenStream;

/// Leaves the item as it is.
#[proc_macro_attribute]
pub fn napi(_: TokenStream, item: TokenStream) -> TokenStream {
	item
}
