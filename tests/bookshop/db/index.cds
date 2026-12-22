using from './change-logs';
using from './joins-and-unions';
using {cuid} from '@sap/cds/common';


namespace sap.change_tracking;

@title: 'Different field types'
entity DifferentFieldTypes : cuid {
      title     : String      @changelog;
      largeText : LargeString @changelog;
      dateTime  : DateTime;
      dateTimeWTZ  : DateTime @changelog @Common.Timezone : 'Europe/Berlin';
      dateTimeWDTZ  : DateTime @changelog @Common.Timezone : timeZone;
      timeZone: String default 'Europe/Berlin' @Common.IsTimezone;
      timestamp : Timestamp;
      number    : Decimal;
      numberWithScale : Decimal(11, 4);
      bool      : Boolean;
      image     : LargeBinary @changelog; // Unsupported - should trigger warning
      icon      : Binary      @changelog; // Unsupported - should trigger warning
      dppField1 : String      @PersonalData.IsPotentiallyPersonal;
      dppField2 : String      @PersonalData.IsPotentiallySensitive;
      dppField3 : String      @PersonalData.FieldSemantics: 'DataControllerID';
      // Elements for testing @Common.Timezone with service-level-only @changelog
      srvDateTimeWTZ          : DateTime @Common.Timezone : 'Europe/Berlin';
      srvDateTimeWDTZ         : DateTime @Common.Timezone : timeZone;
      srvRenamedDateTimeWDTZ  : DateTime @Common.Timezone : timeZone;
      plainDateTime           : DateTime;
      @changelog: false
      children  : Composition of many DifferentFieldTypesChildren
                    on children.parent = $self;
      nonExistent : Association to one NonExistentTable @changelog: [nonExistent.name]; // Unsupported - should trigger warning
}

entity DifferentFieldTypesChildren : cuid {
      parent : Association to one DifferentFieldTypes;
      double : Double;
}

// Test for 4-level composition hierarchy: GrandRootSample -> RootSample -> Level1Sample -> Level2Sample
entity GrandRootSample {
  key ID       : String;
      children : Composition of many RootSample
                   on children.grandParent = $self;
      title    : String @title: 'GrandRoot Sample Title';
}

// Test for key which include special character: '/' -- draft disabled
entity RootSample {
  key ID          : String;
      grandParent : Association to one GrandRootSample;
      children    : Composition of many Level1Sample
                      on children.parent = $self;
      title       : String @title: 'Root Sample Title';
}

entity Level1Sample {
  key ID       : String;
      parent   : Association to one RootSample;
      children : Composition of many Level2Sample
                   on children.parent = $self;
      title    : String @title: 'Level1 Sample Title';
}

entity Level2Sample {
  key ID     : String;
      title  : String @title: 'Level2 Sample Title';
      order  : Integer;
      parent : Association to one Level1Sample;
}

// By intent no @changelog on the entity level
@title: '{i18n>bookStore.objectTitle}'
entity TrackingComposition : cuid {
      name                 : String;
      children             : Composition of many ComposedEntities
                               on children.parent = $self;
      childrenAspectOne    : Composition of one CompositionAspect;
      childrenAspectMany   : Composition of many CompositionAspect;
      childrenExplicitOne  : Composition of one ExplicitCompositionOne
                               on childrenExplicitOne.parent = $self;
      childrenExplicitMany : Composition of many ExplicitCompositionMany
                               on childrenExplicitMany.parent = $self;
}

aspect CompositionAspect : cuid {
      aspect : String;
}

entity ExplicitCompositionOne : cuid {
      parentID : UUID;
      parent   : Association to one TrackingComposition
                   on parent.ID = parentID;
      title    : String;
      price    : Decimal;
}

entity ExplicitCompositionMany : cuid {
      parentID : UUID;
      parent   : Association to one TrackingComposition
                   on parent.ID = parentID;
      title    : String;
      price    : Decimal;
}

// By intent no @changelog on the entity level
@title: '{i18n>books.objectTitle}'
entity ComposedEntities : cuid {
      parent : Association to one TrackingComposition;
      title  : String;
      price  : Decimal;
}

entity CompositeKeyParent {
  key year  : Integer;
  key code  : String;
      title : String;
      items : Composition of many {
        key ID    : UUID;
            value : String;
      };
}

@changelog: [title]
entity ObjectIdFallbackParent : cuid {
  title    : String @changelog;
  @changelog
  children : Composition of many ObjectIdFallbackChild
                 on children.parent = $self;
}

@changelog: [fieldA, fieldB]
entity ObjectIdFallbackChild : cuid {
  parent   : Association to one ObjectIdFallbackParent;
  fieldA   : String @changelog;
  fieldB   : String @changelog;
  name     : String @changelog;
}

@cds.persistence.skip
entity NonExistentTable : cuid {
      name : String;
}

entity CustomTypeKeyTable {
  key abc : CustomType;
      name : String;
      timezone : String default 'Asia/Riyadh' @Common.IsTimezone @changelog;
}

type CustomType : Association to one TrackingComposition;

// DB-level view (select *) shadowing the composition parent mapping
//
// VersionWithAssignments has a composition 'assignments' pointing to VersionAssignment
// VersionsForLock is a DB-level view that inherits the same composition
entity VersionWithAssignments : cuid {
      title       : String;
      assignments : Composition of many VersionAssignment
                      on assignments.version = $self;
}

entity VersionAssignment : cuid {
      version : Association to one VersionWithAssignments @changelog: [version.title];
      tag     : String @changelog;
}

// DB-level view that inherits the 'assignments' composition from VersionWithAssignments
entity VersionsForLock as select from VersionWithAssignments { * };

// `salary` is @PersonalData; a leaky @changelog annotation is applied in
// feature-testing.cds. The Expr variants differ only in how deeply their
// annotation nests the manager.salary ref.
entity Employees : cuid {
      name           : String;
      officeLocation : String;
      salary         : Decimal @PersonalData.IsPotentiallyPersonal;
      manager        : Association to Employees;
}

// top-level expression
entity EmployeesExpr : Employees {
  manager : Association to EmployeesExpr;
}

// ref nested in a sub-expression
entity EmployeesNestedExpr : Employees {
  manager : Association to EmployeesNestedExpr;
}

// ref nested in function-call arguments
entity EmployeesFuncExpr : Employees {
  manager : Association to EmployeesFuncExpr;
}

// Three-level composition-of-many chain for the nested deep-write skip test.
// The leaf's service projection is annotated @changelog: false; a single deep
// write (root -> mid[] -> leaf[]) must set the leaf skip var so no leaf rows are logged.
entity SkipRoot : cuid {
  title : String @changelog;
  mids  : Composition of many SkipMid on mids.parent = $self;
}

entity SkipMid : cuid {
  parent : Association to one SkipRoot;
  label  : String @changelog;
  leaves : Composition of many SkipLeaf on leaves.parent = $self;
}

entity SkipLeaf : cuid {
  parent : Association to one SkipMid;
  note   : String @changelog;
}

// 3-level composition chain with composite keys on the root and the intermediate
// level: leaf changes must be linked up to the root's composition entry.
entity CkRoot {
  key year  : Integer;
  key code  : String;
      title : String @changelog;
      mids  : Composition of many CkMid on mids.root = $self;
}

@changelog: [name]
entity CkMid {
  key region : String;
  key seq    : Integer;
      root   : Association to one CkRoot;
      name   : String @changelog;
      leaves : Composition of many CkLeaf on leaves.mid = $self;
}

entity CkLeaf : cuid {
  mid  : Association to one CkMid;
  note : String @changelog;
}

// Backlinks that list the parent's composite key in a different order than the
// parent declares it (2-level and 3-level): changes must still be linked to the
// parent's own entityKey, not to a parent with swapped key values.
@changelog: [name]
entity FkOrderParent {
  key a        : String;
  key b        : String;
      name     : String;
      children : Composition of many FkOrderChild on children.parent = $self;
}

entity FkOrderChild : cuid {
  parent : Association to one FkOrderParent { b, a };
  note   : String @changelog;
}

@changelog: [name]
entity FkOrderUParent {
  key a        : String;
  key b        : String;
      name     : String;
      children : Composition of many FkOrderUChild on children.parent = $self;
}

// Unmanaged backlink whose on-condition lists FkOrderUParent's keys (a, b) as b, a
entity FkOrderUChild : cuid {
  parent_a : String;
  parent_b : String;
  parent   : Association to one FkOrderUParent on parent.b = parent_b and parent.a = parent_a;
  note     : String @changelog;
}

entity FkOrderRoot : cuid {
  title : String;
  mids  : Composition of many FkOrderMid on mids.root = $self;
}

@changelog: [name]
entity FkOrderMid {
  key region : String;
  key seq    : String;
      root   : Association to one FkOrderRoot;
      name   : String;
      leaves : Composition of many FkOrderLeaf on leaves.mid = $self;
}

entity FkOrderLeaf : cuid {
  mid  : Association to one FkOrderMid { seq, region };
  note : String @changelog;
}

// 3-level composition chain whose leaf backlink covers only part of the
// intermediate level's composite key: it does not identify a single PkMid.
entity PkRoot : cuid {
  title : String;
  mids  : Composition of many PkMid on mids.root = $self;
}

@changelog: [name]
entity PkMid {
  key region : String;
  key seq    : Integer;
      root   : Association to one PkRoot;
      name   : String @changelog;
      leaves : Composition of many PkLeaf on leaves.mid = $self;
}

entity PkLeaf : cuid {
  mid  : Association to one PkMid { region };
  note : String @changelog;
}

// Backlinks that bind as many columns as PkPair has keys, but not all of its keys
// (PkByName binds `name` instead of `seq`), or all of its keys with the operands of
// the on condition in either order (PkReversed).
@changelog: [name]
entity PkPair {
  key region   : String;
  key seq      : Integer;
      name     : String;
      byName   : Composition of many PkByName on byName.pair = $self;
      reversed : Composition of many PkReversed on reversed.pair = $self;
}

entity PkByName : cuid {
  pair : Association to one PkPair { region, name };
  note : String @changelog;
}

entity PkReversed : cuid {
  pair_region : String;
  pair_seq    : Integer;
  pair        : Association to one PkPair on pair_region = pair.region and pair.seq = pair_seq;
  note        : String @changelog;
}

// 3-level composition chain whose middle backlink covers only part of the top
// level's composite key: bottom changes are linked to their PkMiddle, but the
// chain stops there.
entity PkTop {
  key a       : String;
  key b       : String;
      title   : String;
      middles : Composition of many PkMiddle on middles.top = $self;
}

@changelog: [name]
entity PkMiddle : cuid {
  top     : Association to one PkTop { a };
  name    : String @changelog;
  bottoms : Composition of many PkBottom on bottoms.middle = $self;
}

entity PkBottom : cuid {
  middle : Association to one PkMiddle;
  note   : String @changelog;
}

// a full projection and a narrow one that excludes `secret`. Used to check whether
// /changes on the narrow projection leaks changelog rows for the hidden field.
entity ProjectionScoped : cuid {
  publicField : String @changelog;
  secret      : String @changelog;
}
