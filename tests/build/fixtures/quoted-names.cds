using from '../../../index.cds';

namespace quoted.names;

@changelog: [name]
entity Stores {
  key ID      : UUID;
      name    : String  @changelog;
      books   : Composition of many Books
                  on books.store = $self;
      address : Composition of one Addresses @changelog;
}

@changelog: [title]
entity Books {
  key ID       : UUID;
      title    : String @changelog;
      descr    : localized String;
      store    : Association to Stores;
      author   : Association to Authors @changelog: [author.name];
      chapters : Composition of many Chapters
                   on chapters.book = $self;
}

// table "quoted.names.Books_texts" in quoted mode
annotate Books.texts with {
  descr @changelog;
}

entity Chapters {
  key ID    : UUID;
      title : String @changelog;
      book  : Association to Books;
}

entity Authors {
  key ID   : UUID;
      name : String;
}

entity Addresses {
  key ID   : UUID;
      city : String @changelog;
}
