from slug import slugify


def test_empty():
    assert slugify("") == ""


def test_single_word():
    assert slugify("cookbook") == "cookbook"


def test_spaces():
    assert slugify("  five   tests  ") == "five-tests"


def test_punctuation():
    assert slugify("files, ports & more!") == "files-ports-more"


def test_mixed_case():
    assert slugify("Python 3 and TypeScript") == "python-3-and-typescript"
