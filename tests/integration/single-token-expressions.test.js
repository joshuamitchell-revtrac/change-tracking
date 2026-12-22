const cds = require('@sap/cds');
const bookshop = require('path').resolve(__dirname, './../bookshop');
cds.test(bookshop);

// A @changelog expression that is a single token (a function call, a cast or a literal) compiles
// to { "=": true, func | ref + cast | val } without an `xpr`. See SingleTokenExpr* in db/index.cds.
describe('Single-token @changelog expressions', () => {
  const changesOf = async (entity, entityKey) => {
    const { ChangeView } = (await cds.connect.to('VariantTesting')).entities;
    return SELECT.from(ChangeView).where({ entity: `sap.change_tracking.${entity}`, entityKey });
  };

  it('uses a function call as objectID and as labels of a scalar and an association element', async () => {
    const { SingleTokenExprAuthors, SingleTokenExprBooks } = (await cds.connect.to('VariantTesting')).entities;
    const authorID = cds.utils.uuid();
    const bookID = cds.utils.uuid();
    await INSERT.into(SingleTokenExprAuthors).entries({ ID: authorID, name: 'Frank Herbert' });
    await INSERT.into(SingleTokenExprBooks).entries({ ID: bookID, title: 'Dune', author_ID: authorID });

    let changes = await changesOf('SingleTokenExprBooks', bookID);
    // entity @changelog: (upper(title)), title @changelog: (lower(title))
    const titleCreate = changes.find((c) => c.attribute === 'title' && c.modification === 'create');
    expect(titleCreate).toMatchObject({ valueChangedTo: 'Dune', valueChangedToLabel: 'dune', objectID: 'DUNE' });
    // author @changelog: (upper(author.name))
    const authorCreate = changes.find((c) => c.attribute === 'author' && c.modification === 'create');
    expect(authorCreate).toMatchObject({ valueChangedTo: authorID, valueChangedToLabel: 'FRANK HERBERT', objectID: 'DUNE' });

    await UPDATE(SingleTokenExprBooks).where({ ID: bookID }).with({ title: 'Dune Messiah' });

    changes = await changesOf('SingleTokenExprBooks', bookID);
    const titleUpdate = changes.find((c) => c.attribute === 'title' && c.modification === 'update');
    expect(titleUpdate).toMatchObject({
      valueChangedFrom: 'Dune',
      valueChangedTo: 'Dune Messiah',
      valueChangedFromLabel: 'dune',
      valueChangedToLabel: 'dune messiah',
      objectID: 'DUNE MESSIAH'
    });
  });

  it('uses a cast as objectID, a literal as label and a function call on a composition field', async () => {
    const { SingleTokenExprBooks, SingleTokenExprChapters } = (await cds.connect.to('VariantTesting')).entities;
    const bookID = cds.utils.uuid();
    const chapterID = cds.utils.uuid();
    await INSERT.into(SingleTokenExprBooks).entries({ ID: bookID, title: 'Dune' });
    await INSERT.into(SingleTokenExprChapters).entries({ ID: chapterID, book_ID: bookID, number: 3, note: 'draft' });

    const chapterChanges = await changesOf('SingleTokenExprChapters', chapterID);
    // entity @changelog: (cast(number as String))
    const numberCreate = chapterChanges.find((c) => c.attribute === 'number' && c.modification === 'create');
    expect(numberCreate).toMatchObject({ valueChangedTo: '3', objectID: '3' });
    // note @changelog: ('n/a')
    const noteCreate = chapterChanges.find((c) => c.attribute === 'note' && c.modification === 'create');
    expect(noteCreate).toMatchObject({ valueChangedTo: 'draft', valueChangedToLabel: 'n/a', objectID: '3' });

    // chapters @changelog: (upper(title)) on the parent's composition field
    const bookChanges = await changesOf('SingleTokenExprBooks', bookID);
    const compositionChange = bookChanges.find((c) => c.attribute === 'chapters');
    expect(compositionChange).toMatchObject({ valueDataType: 'cds.Composition', objectID: 'DUNE' });
  });
});
